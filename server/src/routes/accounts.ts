import type { FastifyInstance } from 'fastify';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Config } from '../config.js';
import { badRequest, notFound } from '../errors.js';
import { requireUser } from '../auth/plugin.js';
import { enqueue } from '../jobs/queue.js';
import { connectAccount, disconnectAccount } from '../mail/accounts.js';
import { redirectUri, type MailDeps } from '../mail/index.js';
import { PROVIDERS, ProviderError, ReauthRequired, type ProviderId } from '../mail/types.js';
import { hashToken, newToken } from '../security/tokens.js';
import { parse } from './validate.js';

const providerParam = z.object({ provider: z.enum(PROVIDERS as [ProviderId, ...ProviderId[]]) });
const idParam = z.object({ id: z.string().uuid() });
const STATE_TTL_SEC = 600;

/** Traduce los errores que devuelve el proveedor al volver del OAuth. */
function oauthErrorMessage(error: string, description = ''): string {
  // AADSTS65001 / 90094 / 90095: el tenant exige aprobación del administrador.
  if (/AADSTS(65001|90094|90095)/.test(description) || error === 'consent_required') {
    return 'Tu organización exige que un administrador apruebe esta app antes de conectar la cuenta.';
  }
  if (error === 'access_denied') return 'Se canceló la autorización.';
  return `El proveedor devolvió un error: ${error}.`;
}

export function accountRoutes(app: FastifyInstance, config: Config, mail: MailDeps) {
  const { db } = mail;

  app.get('/api/accounts', async (req) => {
    const s = requireUser(req);
    const { rows } = await db.query(
      `select id, provider, email, display_name as "displayName", status, last_sync_at as "lastSyncAt",
              last_error as "lastError", connected_at as "connectedAt",
              (select count(*)::int from messages m where m.account_id = a.id) as "messageCount"
         from mail_accounts a where user_id = $1 order by created_at`,
      [s.user.id],
    );
    return {
      accounts: rows,
      providers: { google: !!mail.providers.google, microsoft: !!mail.providers.microsoft },
    };
  });

  /** Inicia el OAuth: devuelve la URL del proveedor. Con accountId, es una reautorización. */
  app.post('/api/oauth/:provider/start', async (req) => {
    const s = requireUser(req);
    const { provider } = parse(providerParam, req.params);
    const body = parse(z.object({ accountId: z.string().uuid().optional() }), req.body ?? {});
    const prov = mail.providers[provider];
    if (!prov) throw badRequest('Este proveedor no está configurado en el servidor.');

    let loginHint: string | undefined;
    if (body.accountId) {
      const { rows } = await db.query('select email from mail_accounts where id = $1 and user_id = $2 and provider = $3', [
        body.accountId,
        s.user.id,
        provider,
      ]);
      if (!rows[0]) throw notFound('Cuenta no encontrada.');
      loginHint = rows[0].email;
    }

    const state = newToken();
    const codeVerifier = newToken(); // PKCE: 43 caracteres base64url
    const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
    await db.query(`delete from oauth_states where expires_at < now()`);
    await db.query(
      `insert into oauth_states (state_hash, session_id, user_id, provider, code_verifier, account_id, expires_at)
       values ($1, $2, $3, $4, $5, $6, now() + make_interval(secs => $7))`,
      [hashToken(state), s.id, s.user.id, provider, codeVerifier, body.accountId ?? null, STATE_TTL_SEC],
    );
    return {
      url: prov.authUrl({ state, codeChallenge, redirectUri: redirectUri(config.appOrigin, provider), loginHint }),
    };
  });

  /** El frontend reenvía acá lo que el proveedor devolvió en la URL de retorno. */
  app.post('/api/oauth/:provider/callback', async (req) => {
    const s = requireUser(req);
    const { provider } = parse(providerParam, req.params);
    const body = parse(
      z.object({
        state: z.string().min(10).max(200),
        code: z.string().max(4000).optional(),
        error: z.string().max(200).optional(),
        errorDescription: z.string().max(2000).optional(),
      }),
      req.body,
    );

    // Un solo uso, de la misma sesión que lo inició, sin vencer.
    const { rows } = await db.query(
      `delete from oauth_states where state_hash = $1 and provider = $2
       returning session_id, user_id, code_verifier, account_id, expires_at > now() as valid`,
      [hashToken(body.state), provider],
    );
    const st = rows[0];
    if (!st || !st.valid || st.session_id !== s.id || st.user_id !== s.user.id) {
      throw badRequest('La autorización venció o no corresponde a esta sesión. Empezá de nuevo.', 'bad_state');
    }
    if (body.error) throw badRequest(oauthErrorMessage(body.error, body.errorDescription), 'oauth_error');
    if (!body.code) throw badRequest('Falta el código de autorización.');

    const prov = mail.providers[provider];
    if (!prov) throw badRequest('Este proveedor no está configurado en el servidor.');
    try {
      const tokens = await prov.exchangeCode({
        code: body.code,
        codeVerifier: st.code_verifier,
        redirectUri: redirectUri(config.appOrigin, provider),
      });
      const account = await connectAccount(mail, {
        userId: s.user.id,
        provider,
        tokens,
        targetAccountId: st.account_id,
      });
      await enqueue(db, 'sync-account', { accountId: account.id }, { dedupeKey: `sync:${account.id}` });
      return { account };
    } catch (err) {
      if (err instanceof ReauthRequired || err instanceof ProviderError) {
        req.log.warn({ err }, 'falló la conexión de la cuenta');
        throw badRequest(err instanceof ProviderError ? err.message : 'El proveedor rechazó la autorización.', 'oauth_error');
      }
      throw err;
    }
  });

  async function ownAccount(userId: string, id: string) {
    const { rows } = await db.query('select id, status from mail_accounts where id = $1 and user_id = $2', [id, userId]);
    if (!rows[0]) throw notFound('Cuenta no encontrada.');
    return rows[0] as { id: string; status: string };
  }

  app.post('/api/accounts/:id/sync', async (req) => {
    const s = requireUser(req);
    const { id } = parse(idParam, req.params);
    const a = await ownAccount(s.user.id, id);
    if (!['connected', 'syncing', 'error'].includes(a.status)) throw badRequest('La cuenta no está activa.');
    await db.query('update mail_accounts set next_sync_at = now() where id = $1', [id]);
    await enqueue(db, 'sync-account', { accountId: id }, { dedupeKey: `sync:${id}` });
    return { ok: true };
  });

  app.post('/api/accounts/:id/disconnect', async (req) => {
    const s = requireUser(req);
    const { id } = parse(idParam, req.params);
    await ownAccount(s.user.id, id);
    await disconnectAccount(mail, id);
    return { ok: true };
  });

  /** Elimina la cuenta y todos sus correos guardados en la app (la casilla real no se toca). */
  app.delete('/api/accounts/:id', async (req) => {
    const s = requireUser(req);
    const { id } = parse(idParam, req.params);
    await ownAccount(s.user.id, id);
    await disconnectAccount(mail, id);
    await db.query('delete from mail_accounts where id = $1', [id]);
    return { ok: true };
  });

  /** Últimos correos sincronizados (vista provisoria hasta la bandeja de la Fase 3). */
  app.get('/api/messages', async (req) => {
    const s = requireUser(req);
    const { limit } = parse(z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) }), req.query);
    const { rows } = await db.query(
      `select m.id, a.email as "accountEmail", a.provider, m.from_name as "fromName", m.from_email as "fromEmail",
              m.subject, m.snippet, m.received_at as "receivedAt", m.has_attachments as "hasAttachments", m.is_read as "isRead"
         from messages m join mail_accounts a on a.id = m.account_id
        where m.user_id = $1 order by m.received_at desc limit $2`,
      [s.user.id, limit],
    );
    return { messages: rows };
  });
}
