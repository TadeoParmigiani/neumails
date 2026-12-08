import type { Config } from '../config.js';
import type { Queryable } from '../db.js';
import { hashToken, newToken } from '../security/tokens.js';

/** Crea un enlace de recuperación de un solo uso (anula los anteriores sin usar). */
export async function createPasswordResetLink(db: Queryable, config: Config, userId: string): Promise<string> {
  const token = newToken();
  await db.query('update password_resets set used_at = now() where user_id = $1 and used_at is null', [userId]);
  await db.query(
    `insert into password_resets (user_id, token_hash, expires_at)
     values ($1, $2, now() + make_interval(secs => $3::double precision))`,
    [userId, hashToken(token), config.security.passwordResetTtlMs / 1000],
  );
  // El token va en el fragmento (#): el navegador no lo envía al servidor ni en el Referer.
  return `${config.appOrigin}/restablecer#t=${token}`;
}
