import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Config } from '../config.js';
import { tx, type Db } from '../db.js';
import { badRequest, HttpError, notFound } from '../errors.js';
import type { Mailer } from '../mail.js';
import { requireRole } from '../auth/plugin.js';
import { createPasswordResetLink } from '../auth/password-resets.js';
import { deleteUserSessions } from '../auth/sessions.js';
import { hashToken, newToken } from '../security/tokens.js';
import { parse } from './validate.js';

const role = z.enum(['admin', 'operator']);
const idParam = z.object({ id: z.string().uuid() });

/** Gestión de usuarios e invitaciones. Solo Administrador. */
export function adminRoutes(app: FastifyInstance, db: Db, config: Config, mailer: Mailer) {
  app.addHook('preHandler', async (req) => {
    if (req.url.startsWith('/api/admin/')) requireRole(req, 'admin');
  });

  app.get('/api/admin/users', async () => {
    const { rows } = await db.query(
      `select id, email, name, role, status, last_login_at as "lastLoginAt", created_at as "createdAt",
              (locked_until is not null and locked_until > now()) as locked
         from users order by lower(name)`,
    );
    return { users: rows };
  });

  app.patch('/api/admin/users/:id', async (req) => {
    const me = requireRole(req, 'admin');
    const { id } = parse(idParam, req.params);
    const body = parse(z.object({ role: role.optional(), status: z.enum(['active', 'disabled']).optional() }), req.body);
    if (id === me.user.id) throw badRequest('No podés cambiar tu propio rol ni desactivarte.', 'self');

    await tx(db, async (c) => {
      // Bloquea las filas de administradores para que dos cambios simultáneos no dejen la app sin admin.
      const admins = await c.query(`select id from users where role = 'admin' and status = 'active' for update`);
      const target = await c.query('select role, status from users where id = $1 for update', [id]);
      const t = target.rows[0];
      if (!t) throw notFound('Usuario no encontrado.');
      const losesAdmin =
        t.role === 'admin' && t.status === 'active' && (body.role === 'operator' || body.status === 'disabled');
      if (losesAdmin && admins.rowCount! <= 1) throw badRequest('Tiene que quedar al menos un administrador activo.');
      await c.query(
        'update users set role = coalesce($2, role), status = coalesce($3, status), updated_at = now() where id = $1',
        [id, body.role ?? null, body.status ?? null],
      );
      if (body.status === 'disabled') await deleteUserSessions(c, id);
    });
    return { ok: true };
  });

  app.post('/api/admin/users/:id/unlock', async (req) => {
    const { id } = parse(idParam, req.params);
    const r = await db.query('update users set failed_logins = 0, locked_until = null where id = $1', [id]);
    if (!r.rowCount) throw notFound('Usuario no encontrado.');
    return { ok: true };
  });

  /** Enlace de recuperación para pasarle a mano al usuario (útil si no hay SMTP). */
  app.post('/api/admin/users/:id/reset-link', async (req) => {
    const { id } = parse(idParam, req.params);
    const { rows } = await db.query(`select id from users where id = $1 and status = 'active'`, [id]);
    if (!rows[0]) throw notFound('Usuario no encontrado o desactivado.');
    return { link: await createPasswordResetLink(db, config, id) };
  });

  app.get('/api/admin/invitations', async () => {
    const { rows } = await db.query(
      `select i.id, i.email, i.role, i.created_at as "createdAt", i.expires_at as "expiresAt",
              (i.expires_at <= now()) as expired, u.name as "invitedBy"
         from invitations i left join users u on u.id = i.invited_by
        where i.accepted_at is null and i.revoked_at is null
        order by i.created_at desc`,
    );
    return { invitations: rows };
  });

  app.post('/api/admin/invitations', async (req) => {
    const me = requireRole(req, 'admin');
    const body = parse(z.object({ email: z.string().trim().toLowerCase().email().max(254), role }), req.body);
    const token = newToken();
    const invitation = await tx(db, async (c) => {
      const exists = await c.query('select 1 from users where lower(email) = $1', [body.email]);
      if (exists.rowCount) throw new HttpError(409, 'Ya existe un usuario con ese email.', 'exists');
      await c.query(
        'update invitations set revoked_at = now() where lower(email) = $1 and accepted_at is null and revoked_at is null',
        [body.email],
      );
      const { rows } = await c.query(
        `insert into invitations (email, role, token_hash, invited_by, expires_at)
         values ($1, $2, $3, $4, now() + make_interval(secs => $5::double precision))
         returning id, email, role, expires_at as "expiresAt"`,
        [body.email, body.role, hashToken(token), me.user.id, config.security.invitationTtlMs / 1000],
      );
      return rows[0];
    });
    const link = `${config.appOrigin}/invitacion#t=${token}`;
    mailer
      .send(
        body.email,
        'Invitación al Organizador de correo',
        `${me.user.name} te invitó al Organizador de correo.\n\nPara crear tu cuenta entrá a este enlace (vale 72 horas y un solo uso):\n\n${link}`,
      )
      .catch((err) => req.log.error({ err }, 'no se pudo enviar la invitación'));
    return { invitation, link };
  });

  app.delete('/api/admin/invitations/:id', async (req) => {
    const { id } = parse(idParam, req.params);
    const r = await db.query(
      'update invitations set revoked_at = now() where id = $1 and accepted_at is null and revoked_at is null',
      [id],
    );
    if (!r.rowCount) throw notFound('Invitación no encontrada.');
    return { ok: true };
  });
}
