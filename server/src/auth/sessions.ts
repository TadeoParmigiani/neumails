import type { Queryable } from '../db.js';
import { hashToken, newToken } from '../security/tokens.js';

export type Role = 'admin' | 'operator';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface Session {
  id: string;
  csrfToken: string;
  user: SessionUser;
}

export interface SessionLimits {
  sessionIdleMs: number;
  sessionAbsoluteMs: number;
}

export async function createSession(
  db: Queryable,
  userId: string,
  meta: { ip?: string; userAgent?: string },
): Promise<{ token: string; csrfToken: string }> {
  const token = newToken();
  const csrfToken = newToken();
  await db.query(
    'insert into sessions (id, user_id, csrf_token, ip, user_agent) values ($1, $2, $3, $4, $5)',
    [hashToken(token), userId, csrfToken, meta.ip ?? null, meta.userAgent?.slice(0, 300) ?? null],
  );
  return { token, csrfToken };
}

/**
 * Busca la sesión del token y renueva su "último uso".
 * Vence con 30 min sin uso o 12 h desde el login, lo que ocurra primero.
 */
export async function loadSession(db: Queryable, token: string, limits: SessionLimits): Promise<Session | null> {
  const id = hashToken(token);
  const { rows } = await db.query(
    `update sessions s set last_seen_at = now()
       from users u
      where s.id = $1 and u.id = s.user_id and u.status = 'active'
        and s.last_seen_at > now() - make_interval(secs => $2::double precision)
        and s.created_at  > now() - make_interval(secs => $3::double precision)
      returning s.id, s.csrf_token, u.id as user_id, u.email, u.name, u.role`,
    [id, limits.sessionIdleMs / 1000, limits.sessionAbsoluteMs / 1000],
  );
  const r = rows[0];
  if (!r) {
    await db.query('delete from sessions where id = $1', [id]);
    return null;
  }
  return { id: r.id, csrfToken: r.csrf_token, user: { id: r.user_id, email: r.email, name: r.name, role: r.role } };
}

export async function deleteSession(db: Queryable, sessionId: string) {
  await db.query('delete from sessions where id = $1', [sessionId]);
}

/** Cierra todas las sesiones del usuario, salvo (opcionalmente) la actual. */
export async function deleteUserSessions(db: Queryable, userId: string, exceptSessionId?: string) {
  await db.query('delete from sessions where user_id = $1 and id is distinct from $2', [userId, exceptSessionId ?? null]);
}

export async function purgeExpiredSessions(db: Queryable, limits: SessionLimits) {
  await db.query(
    `delete from sessions
      where last_seen_at < now() - make_interval(secs => $1::double precision)
         or created_at   < now() - make_interval(secs => $2::double precision)`,
    [limits.sessionIdleMs / 1000, limits.sessionAbsoluteMs / 1000],
  );
}
