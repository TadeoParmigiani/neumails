import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Config } from '../config.js';
import { tx, type Db } from '../db.js';
import { badRequest, HttpError } from '../errors.js';
import { setSessionCookie } from '../auth/plugin.js';
import { createSession } from '../auth/sessions.js';
import { hashPassword, passwordProblem } from '../security/passwords.js';
import { hashToken } from '../security/tokens.js';
import { parse } from './validate.js';

const INVALID = 'La invitación no es válida, ya se usó o venció. Pedile una nueva al administrador.';

/** Rutas públicas para quien recibió una invitación. */
export function invitationRoutes(app: FastifyInstance, db: Db, config: Config) {
  const strict = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };
  const tokenSchema = z.string().min(10).max(200);

  // POST para que el token no quede en logs de URL.
  app.post('/api/invitations/inspect', strict, async (req) => {
    const { token } = parse(z.object({ token: tokenSchema }), req.body);
    const { rows } = await db.query(
      `select email from invitations
        where token_hash = $1 and accepted_at is null and revoked_at is null and expires_at > now()`,
      [hashToken(token)],
    );
    if (!rows[0]) throw badRequest(INVALID, 'invalid_token');
    return { email: rows[0].email };
  });

  app.post('/api/invitations/accept', strict, async (req, reply) => {
    const body = parse(
      z.object({ token: tokenSchema, name: z.string().trim().min(1).max(100), password: z.string() }),
      req.body,
    );
    const problem = passwordProblem(body.password, config.security.minPasswordLength);
    if (problem) throw badRequest(problem, 'weak_password');
    const hash = await hashPassword(body.password);

    const userId = await tx(db, async (c) => {
      const { rows } = await c.query(
        `update invitations set accepted_at = now()
          where token_hash = $1 and accepted_at is null and revoked_at is null and expires_at > now()
          returning email, role`,
        [hashToken(body.token)],
      );
      const inv = rows[0];
      if (!inv) throw badRequest(INVALID, 'invalid_token');
      const exists = await c.query('select 1 from users where lower(email) = lower($1)', [inv.email]);
      if (exists.rowCount) throw new HttpError(409, 'Ya existe una cuenta con ese email.', 'exists');
      const ins = await c.query(
        'insert into users (email, name, role, password_hash) values ($1, $2, $3, $4) returning id',
        [inv.email, body.name, inv.role, hash],
      );
      return ins.rows[0].id as string;
    });

    const { token } = await createSession(db, userId, { ip: req.ip, userAgent: req.headers['user-agent'] });
    setSessionCookie(reply, config, token);
    return { ok: true };
  });
}
