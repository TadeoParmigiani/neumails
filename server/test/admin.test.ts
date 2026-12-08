import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { Client, createUser, setup, teardown, tokenFromLink, type Ctx } from './helpers.js';

let ctx: Ctx;
let admin: Client;
let adminId: string;
beforeEach(async () => {
  if (ctx) await teardown(ctx);
  ctx = await setup();
  adminId = await createUser(ctx.db, 'admin@example.com', 'admin', 'Admin');
  admin = new Client(ctx.app);
  await admin.login('admin@example.com');
});
afterAll(() => teardown(ctx));

describe('invitaciones', () => {
  it('el admin invita, la persona crea su cuenta y queda con sesión iniciada', async () => {
    const inv = await admin.post('/api/admin/invitations', { email: 'Beto@Example.com', role: 'operator' });
    expect(inv.statusCode).toBe(200);
    const token = tokenFromLink(inv.json().link);

    const beto = new Client(ctx.app);
    expect((await beto.post('/api/invitations/inspect', { token })).json()).toEqual({ email: 'beto@example.com' });
    const accept = await beto.post('/api/invitations/accept', { token, name: 'Beto', password: 'clave-de-beto-larga' });
    expect(accept.statusCode).toBe(200);
    expect((await beto.refreshCsrf()).json().user).toMatchObject({ email: 'beto@example.com', role: 'operator' });

    // Un solo uso.
    const again = await new Client(ctx.app).post('/api/invitations/accept', { token, name: 'X', password: 'clave-de-beto-larga' });
    expect(again.statusCode).toBe(400);
  });

  it('una invitación revocada no sirve', async () => {
    const inv = (await admin.post('/api/admin/invitations', { email: 'beto@example.com', role: 'operator' })).json();
    expect((await admin.delete(`/api/admin/invitations/${inv.invitation.id}`)).statusCode).toBe(200);
    const res = await new Client(ctx.app).post('/api/invitations/inspect', { token: tokenFromLink(inv.link) });
    expect(res.statusCode).toBe(400);
  });

  it('no invita a un email que ya tiene cuenta', async () => {
    const res = await admin.post('/api/admin/invitations', { email: 'ADMIN@example.com', role: 'operator' });
    expect(res.statusCode).toBe(409);
  });
});

describe('roles', () => {
  it('un operador no accede a la administración', async () => {
    await createUser(ctx.db, 'op@example.com');
    const op = new Client(ctx.app);
    await op.login('op@example.com');
    expect((await op.get('/api/admin/users')).statusCode).toBe(403);
    expect((await op.post('/api/admin/invitations', { email: 'x@example.com', role: 'admin' })).statusCode).toBe(403);
  });

  it('no deja la app sin administradores ni permite cambiarse a sí mismo', async () => {
    expect((await admin.patch(`/api/admin/users/${adminId}`, { role: 'operator' })).statusCode).toBe(400);
    const otro = await createUser(ctx.db, 'otro@example.com', 'admin');
    expect((await admin.patch(`/api/admin/users/${otro}`, { role: 'operator' })).statusCode).toBe(200);
  });

  it('desactivar a un usuario cierra sus sesiones y le impide entrar', async () => {
    const opId = await createUser(ctx.db, 'op@example.com');
    const op = new Client(ctx.app);
    await op.login('op@example.com');
    expect((await admin.patch(`/api/admin/users/${opId}`, { status: 'disabled' })).statusCode).toBe(200);
    expect((await op.get('/api/auth/me')).statusCode).toBe(401);
    expect((await op.login('op@example.com')).statusCode).toBe(401);
  });

  it('el cambio de rol se aplica en la próxima petición', async () => {
    const opId = await createUser(ctx.db, 'op@example.com');
    const op = new Client(ctx.app);
    await op.login('op@example.com');
    await admin.patch(`/api/admin/users/${opId}`, { role: 'admin' });
    expect((await op.get('/api/admin/users')).statusCode).toBe(200);
  });
});
