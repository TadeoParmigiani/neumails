import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Config } from '../config.js';
import { tx, type Db } from '../db.js';
import { badRequest, HttpError } from '../errors.js';
import type { Mailer } from '../mail.js';
import { clearSessionCookie, requireUser, setSessionCookie } from '../auth/plugin.js';
import { createPasswordResetLink } from '../auth/password-resets.js';
import { createSession, deleteSession, deleteUserSessions } from '../auth/sessions.js';
import { hashPassword, passwordProblem, verifyDummy, verifyPassword } from '../security/passwords.js';
import { hashToken } from '../security/tokens.js';
import { parse } from './validate.js';

const email = z.string().trim().toLowerCase().email().max(254);
const LOGIN_FAILED =
  'Email o contraseña incorrectos. Después de 5 intentos fallidos la cuenta se bloquea 15 minutos.';

export function authRoutes(app: FastifyInstance, db: Db, config: Config, mailer: Mailer) {
  const strict = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

  app.post('/api/auth/login', strict, async (req, reply) => {
    const body = parse(z.object({ email, password: z.string().min(1).max(256) }), req.body);

    const { rows } = await db.query(
      `select id, password_hash, status, (locked_until is not null and locked_until > now()) as locked
         from users where lower(email) = $1`,
      [body.email],
    );
    const user = rows[0];
    if (!user || user.status !== 'active' || user.locked) {
      await verifyDummy(body.password);
      throw new HttpError(401, LOGIN_FAILED, 'login_failed');
    }

    if (!(await verifyPassword(user.password_hash, body.password))) {
      // Al llegar al máximo se bloquea y el contador vuelve a cero.
      await db.query(
        `update users set
           failed_logins = case when failed_logins + 1 >= $2 then 0 else failed_logins + 1 end,
           locked_until  = case when failed_logins + 1 >= $2
                                then now() + make_interval(secs => $3::double precision) else locked_until end
         where id = $1`,
        [user.id, config.security.maxFailedLogins, config.security.lockoutMs / 1000],
      );
      throw new HttpError(401, LOGIN_FAILED, 'login_failed');
    }

    await db.query(
      'update users set failed_logins = 0, locked_until = null, last_login_at = now() where id = $1',
      [user.id],
    );
    // Sesión nueva en cada login (evita fijación de sesión).
    if (req.session) await deleteSession(db, req.session.id);
    const { token } = await createSession(db, user.id, { ip: req.ip, userAgent: req.headers['user-agent'] });
    setSessionCookie(reply, config, token);
    return { ok: true };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    if (req.session) await deleteSession(db, req.session.id);
    clearSessionCookie(reply, config);
    return { ok: true };
  });

  app.get('/api/auth/me', async (req) => {
    const s = requireUser(req);
    return { user: s.user, csrfToken: s.csrfToken };
  });

  app.post('/api/auth/password', strict, async (req) => {
    const s = requireUser(req);
    const body = parse(
      z.object({ currentPassword: z.string().min(1).max(256), newPassword: z.string() }),
      req.body,
    );
    const problem = passwordProblem(body.newPassword, config.security.minPasswordLength);
    if (problem) throw badRequest(problem, 'weak_password');
    const { rows } = await db.query('select password_hash from users where id = $1', [s.user.id]);
    if (!rows[0] || !(await verifyPassword(rows[0].password_hash, body.currentPassword))) {
      throw badRequest('La contraseña actual no es correcta.', 'wrong_password');
    }
    await db.query('update users set password_hash = $2, updated_at = now() where id = $1', [
      s.user.id,
      await hashPassword(body.newPassword),
    ]);
    await deleteUserSessions(db, s.user.id, s.id);
    return { ok: true };
  });

  app.post('/api/auth/forgot', strict, async (req) => {
    const body = parse(z.object({ email }), req.body);
    const { rows } = await db.query(`select id, email from users where lower(email) = $1 and status = 'active'`, [
      body.email,
    ]);
    const user = rows[0];
    if (user) {
      const link = await createPasswordResetLink(db, config, user.id);
      // Sin await: la respuesta tarda lo mismo exista o no la cuenta.
      mailer
        .send(
          user.email,
          'Recuperar contraseña',
          `Para elegir una contraseña nueva entrá a este enlace (vale 30 minutos y un solo uso):\n\n${link}\n\nSi no lo pediste, ignorá este correo.`,
        )
        .catch((err) => req.log.error({ err }, 'no se pudo enviar el correo de recuperación'));
    }
    return { ok: true, message: 'Si el email corresponde a una cuenta, te enviamos un enlace para recuperarla.' };
  });

  app.post('/api/auth/reset', strict, async (req) => {
    const body = parse(z.object({ token: z.string().min(10).max(200), password: z.string() }), req.body);
    const problem = passwordProblem(body.password, config.security.minPasswordLength);
    if (problem) throw badRequest(problem, 'weak_password');
    const hash = await hashPassword(body.password);

    await tx(db, async (c) => {
      const { rows } = await c.query(
        `update password_resets r set used_at = now()
           from users u
          where r.token_hash = $1 and r.used_at is null and r.expires_at > now()
            and u.id = r.user_id and u.status = 'active'
          returning r.user_id`,
        [hashToken(body.token)],
      );
      const userId = rows[0]?.user_id;
      if (!userId) throw badRequest('El enlace no es válido o ya venció. Pedí uno nuevo.', 'invalid_token');
      await c.query(
        `update users set password_hash = $2, failed_logins = 0, locked_until = null, updated_at = now() where id = $1`,
        [userId, hash],
      );
      await deleteUserSessions(c, userId);
    });
    return { ok: true };
  });
}
