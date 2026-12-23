import { tx, type Queryable } from '../db.js';
import { badRequest } from '../errors.js';
import type { MailDeps } from './index.js';
import {
  AccessTokenRejected,
  CursorExpired,
  ReauthRequired,
  type MailProvider,
  type ProviderId,
  type TokenSet,
} from './types.js';

export type AccountStatus = 'connected' | 'syncing' | 'reauth_required' | 'error' | 'disconnected';

interface AccountRow {
  id: string;
  user_id: string;
  provider: ProviderId;
  email: string;
  status: AccountStatus;
  refresh_token_enc: string | null;
  access_token_enc: string | null;
  access_token_expires_at: Date | null;
  sync_cursor: string | null;
  connected_at: Date;
  consecutive_errors: number;
}

const ERRORS_BEFORE_ERROR_STATUS = 3;

function provider(deps: MailDeps, id: ProviderId): MailProvider {
  const p = deps.providers[id];
  if (!p) throw badRequest(`La conexión con ${id === 'google' ? 'Gmail' : 'Microsoft'} no está configurada en el servidor.`);
  return p;
}

async function saveTokens(deps: MailDeps, c: Queryable, accountId: string, t: TokenSet) {
  await c.query(
    `update mail_accounts set
       access_token_enc = $2, access_token_expires_at = $3,
       refresh_token_enc = coalesce($4, refresh_token_enc), updated_at = now()
     where id = $1`,
    [
      accountId,
      deps.sealer.seal(t.accessToken, `${accountId}:access`),
      t.expiresAt,
      t.refreshToken ? deps.sealer.seal(t.refreshToken, `${accountId}:refresh`) : null,
    ],
  );
}

async function accessToken(deps: MailDeps, a: AccountRow, forceRefresh = false): Promise<string> {
  const stillValid = a.access_token_expires_at && a.access_token_expires_at.getTime() > Date.now() + 120_000;
  if (a.access_token_enc && stillValid && !forceRefresh) {
    return deps.sealer.open(a.access_token_enc, `${a.id}:access`);
  }
  if (!a.refresh_token_enc) throw new ReauthRequired('No hay refresh token guardado');
  const refresh = deps.sealer.open(a.refresh_token_enc, `${a.id}:refresh`);
  const t = await provider(deps, a.provider).refresh(refresh);
  await saveTokens(deps, deps.db, a.id, t);
  a.access_token_enc = deps.sealer.seal(t.accessToken, `${a.id}:access`);
  a.access_token_expires_at = t.expiresAt;
  return t.accessToken;
}

/** Ejecuta fn con un access token válido; si el proveedor lo rechaza, lo renueva y reintenta una vez. */
async function withToken<T>(deps: MailDeps, a: AccountRow, fn: (token: string) => Promise<T>): Promise<T> {
  try {
    return await fn(await accessToken(deps, a));
  } catch (err) {
    if (!(err instanceof AccessTokenRejected)) throw err;
    return fn(await accessToken(deps, a, true));
  }
}

/**
 * Da de alta (o reconecta) una cuenta después del OAuth.
 * - Cuenta nueva o desconectada: el cursor apunta a "ahora" (no se traen correos viejos).
 * - Reautorización de una cuenta activa: se conserva el cursor para no perder lo que llegó mientras tanto.
 */
export async function connectAccount(
  deps: MailDeps,
  p: { userId: string; provider: ProviderId; tokens: TokenSet; targetAccountId?: string | null },
): Promise<{ id: string; email: string }> {
  const prov = provider(deps, p.provider);
  if (!p.tokens.refreshToken) {
    throw badRequest('El proveedor no entregó un permiso permanente (refresh token). Probá conectar de nuevo.');
  }
  const profile = await prov.profile(p.tokens.accessToken);

  if (p.targetAccountId) {
    const { rows } = await deps.db.query('select email from mail_accounts where id = $1 and user_id = $2', [
      p.targetAccountId,
      p.userId,
    ]);
    if (rows[0] && rows[0].email.toLowerCase() !== profile.email) {
      throw badRequest(`Iniciaste sesión con ${profile.email}, pero la cuenta a reautorizar es ${rows[0].email}.`);
    }
  }

  const existing = await deps.db.query(
    `select id, status, sync_cursor from mail_accounts where user_id = $1 and provider = $2 and lower(email) = $3`,
    [p.userId, p.provider, profile.email],
  );
  const prev = existing.rows[0];
  const keepCursor = prev && prev.sync_cursor && prev.status !== 'disconnected';
  const cursor = keepCursor ? prev.sync_cursor : await prov.initialCursor(p.tokens.accessToken);

  const id = await tx(deps.db, async (c) => {
    const { rows } = await c.query(
      `insert into mail_accounts (user_id, provider, email, display_name, status, sync_cursor)
       values ($1, $2, $3, $4, 'syncing', $5)
       on conflict (user_id, provider, lower(email)) do update set
         display_name = excluded.display_name,
         sync_cursor = excluded.sync_cursor,
         status = case when $6 then 'connected' else 'syncing' end,
         connected_at = case when $6 then mail_accounts.connected_at else now() end,
         last_error = null, consecutive_errors = 0, next_sync_at = now(), updated_at = now()
       returning id`,
      [p.userId, p.provider, profile.email, profile.displayName ?? null, cursor, !!keepCursor],
    );
    const accountId = rows[0].id as string;
    await saveTokens(deps, c, accountId, p.tokens);
    return accountId;
  });
  return { id, email: profile.email };
}

/** Trae los correos nuevos de una cuenta. Los errores del proveedor quedan anotados en la cuenta. */
export async function syncAccount(deps: MailDeps, accountId: string): Promise<{ added: number } | null> {
  const { rows } = await deps.db.query<AccountRow>(
    `select * from mail_accounts where id = $1 and status in ('connected', 'syncing', 'error')`,
    [accountId],
  );
  const a = rows[0];
  if (!a) return null;
  if (!a.sync_cursor) {
    // Sin cursor no hay nada que sincronizar (p. ej. la cuenta de demostración): no reintentar enseguida.
    await deps.db.query(
      `update mail_accounts set next_sync_at = now() + make_interval(secs => $2::double precision) where id = $1`,
      [a.id, deps.syncIntervalSec],
    );
    return null;
  }
  const interval = deps.syncIntervalSec;

  try {
    const prov = provider(deps, a.provider);
    const changes = await withToken(deps, a, (t) => prov.changes(t, a.sync_cursor!));
    let added = 0;
    await tx(deps.db, async (c) => {
      for (const m of changes.messages) {
        // Margen de 5 min por diferencias de reloj; nada anterior a la conexión.
        if (m.receivedAt.getTime() < a.connected_at.getTime() - 5 * 60_000) continue;
        const r = await c.query(
          `insert into messages (account_id, user_id, provider_message_id, thread_id, from_name, from_email,
                                 to_emails, subject, snippet, received_at, has_attachments, is_read)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           on conflict (account_id, provider_message_id) do nothing`,
          [
            a.id, a.user_id, m.providerMessageId, m.threadId ?? null, m.fromName ?? null, m.fromEmail ?? null,
            m.to, m.subject ?? null, m.snippet ?? null, m.receivedAt, m.hasAttachments, m.isRead,
          ],
        );
        added += r.rowCount ?? 0;
      }
      await c.query(
        `update mail_accounts set sync_cursor = $2, status = 'connected', last_sync_at = now(), last_error = null,
           consecutive_errors = 0, next_sync_at = now() + make_interval(secs => $3::double precision), updated_at = now()
         where id = $1`,
        [a.id, changes.cursor, interval],
      );
    });
    return { added };
  } catch (err) {
    if (err instanceof ReauthRequired) {
      await deps.db.query(
        `update mail_accounts set status = 'reauth_required', access_token_enc = null, access_token_expires_at = null,
           last_error = 'El permiso venció o fue revocado. Volvé a autorizar la cuenta.', updated_at = now()
         where id = $1`,
        [a.id],
      );
      return null;
    }
    if (err instanceof CursorExpired) {
      // Se toma un cursor nuevo; lo que llegó en el hueco no se recupera.
      const cursor = await withToken(deps, a, (t) => provider(deps, a.provider).initialCursor(t));
      await deps.db.query(
        `update mail_accounts set sync_cursor = $2, status = 'connected', last_sync_at = now(),
           last_error = 'La sincronización se reinició; pueden faltar correos de un período.',
           next_sync_at = now() + make_interval(secs => $3::double precision), updated_at = now()
         where id = $1`,
        [a.id, cursor, interval],
      );
      return { added: 0 };
    }
    const message = err instanceof Error ? err.message : String(err);
    const errors = a.consecutive_errors + 1;
    // Espera creciente: 1, 2, 4… intervalos, hasta 30 min.
    const wait = Math.min(1800, interval * 2 ** (errors - 1));
    await deps.db.query(
      `update mail_accounts set consecutive_errors = $2::int, last_error = $3,
         status = case when $2::int >= $4::int then 'error' else status end,
         next_sync_at = now() + make_interval(secs => $5::double precision), updated_at = now()
       where id = $1`,
      [a.id, errors, message.slice(0, 500), ERRORS_BEFORE_ERROR_STATUS, wait],
    );
    return null;
  }
}

/** Deja de sincronizar y borra los tokens. Los correos ya guardados se conservan. */
export async function disconnectAccount(deps: MailDeps, accountId: string) {
  const { rows } = await deps.db.query<AccountRow>('select * from mail_accounts where id = $1', [accountId]);
  const a = rows[0];
  if (!a) return;
  const prov = deps.providers[a.provider];
  if (prov?.revoke && a.refresh_token_enc) {
    try {
      await prov.revoke(deps.sealer.open(a.refresh_token_enc, `${a.id}:refresh`));
    } catch {
      // Si falla la revocación igual se borran los tokens locales.
    }
  }
  await deps.db.query(
    `update mail_accounts set status = 'disconnected', refresh_token_enc = null, access_token_enc = null,
       access_token_expires_at = null, sync_cursor = null, last_error = null, updated_at = now()
     where id = $1`,
    [accountId],
  );
}
