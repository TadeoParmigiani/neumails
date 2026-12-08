import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { Client, createUser, PASSWORD, setup, teardown, tokenFromLink, type Ctx } from './helpers.js';

let ctx: Ctx;
beforeEach(async () => {
  if (ctx) await teardown(ctx);
  ctx = await setup();
});
afterAll(() => teardown(ctx));

describe('login y sesión', () => {
  it('inicia sesión, devuelve el usuario y cierra sesión', async () => {
    await createUser(ctx.db, 'ana@example.com', 'operator', 'Ana');
    const c = new Client(ctx.app);
    expect((await c.get('/api/auth/me')).statusCode).toBe(401);

    const login = await c.login('ANA@example.com');
    expect(login.statusCode).toBe(200);
    const cookie = login.cookies.find((k) => k.name === 'sid')!;
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe('Strict');

    const me = await c.get('/api/auth/me');
    expect(me.json().user).toMatchObject({ email: 'ana@example.com', name: 'Ana', role: 'operator' });

    expect((await c.post('/api/auth/logout')).statusCode).toBe(200);
    expect((await c.get('/api/auth/me')).statusCode).toBe(401);
  });

  it('no distingue usuario inexistente de contraseña incorrecta', async () => {
    await createUser(ctx.db, 'ana@example.com');
    const c = new Client(ctx.app);
    const a = await c.login('ana@example.com', 'incorrecta');
    const b = await c.login('nadie@example.com', 'incorrecta');
    expect(a.statusCode).toBe(401);
    expect(a.json()).toEqual(b.json());
  });

  it('bloquea la cuenta tras 5 intentos fallidos y el admin la desbloquea', async () => {
    await createUser(ctx.db, 'admin@example.com', 'admin');
    const anaId = await createUser(ctx.db, 'ana@example.com');
    const c = new Client(ctx.app);
    for (let i = 0; i < 5; i++) await c.login('ana@example.com', 'incorrecta');
    // Bloqueada: ni la contraseña correcta entra.
    expect((await c.login('ana@example.com')).statusCode).toBe(401);

    const admin = new Client(ctx.app);
    await admin.login('admin@example.com');
    expect((await admin.post(`/api/admin/users/${anaId}/unlock`)).statusCode).toBe(200);
    expect((await c.login('ana@example.com')).statusCode).toBe(200);
  });

  it('vence la sesión tras 30 min de inactividad y a las 12 h en total', async () => {
    await createUser(ctx.db, 'ana@example.com');
    const c = new Client(ctx.app);
    await c.login('ana@example.com');
    await ctx.db.query(`update sessions set last_seen_at = now() - interval '31 minutes'`);
    expect((await c.get('/api/auth/me')).statusCode).toBe(401);

    await c.login('ana@example.com');
    await ctx.db.query(`update sessions set created_at = now() - interval '12 hours 1 minute'`);
    expect((await c.get('/api/auth/me')).statusCode).toBe(401);
  });
});

describe('CSRF', () => {
  it('rechaza peticiones que modifican sin token CSRF o desde otro origen', async () => {
    await createUser(ctx.db, 'ana@example.com');
    const c = new Client(ctx.app);
    await c.login('ana@example.com');

    const sinToken = await c.request('POST', '/api/auth/logout', {}, { 'x-csrf-token': 'otro' });
    expect(sinToken.statusCode).toBe(403);

    const otroOrigen = await c.request('POST', '/api/auth/logout', {}, { origin: 'https://malo.example' });
    expect(otroOrigen.statusCode).toBe(403);

    const loginAjeno = await new Client(ctx.app).request(
      'POST', '/api/auth/login', { email: 'ana@example.com', password: PASSWORD }, { origin: 'https://malo.example' },
    );
    expect(loginAjeno.statusCode).toBe(403);
  });
});

describe('contraseñas', () => {
  it('cambia la contraseña y cierra las otras sesiones', async () => {
    await createUser(ctx.db, 'ana@example.com');
    const pc = new Client(ctx.app);
    const celu = new Client(ctx.app);
    await pc.login('ana@example.com');
    await celu.login('ana@example.com');

    const res = await pc.post('/api/auth/password', { currentPassword: PASSWORD, newPassword: 'otra-clave-bien-larga' });
    expect(res.statusCode).toBe(200);
    expect((await pc.get('/api/auth/me')).statusCode).toBe(200);
    expect((await celu.get('/api/auth/me')).statusCode).toBe(401);
  });

  it('recupera la contraseña con un enlace de un solo uso', async () => {
    await createUser(ctx.db, 'ana@example.com');
    const c = new Client(ctx.app);
    const forgot = await c.post('/api/auth/forgot', { email: 'ana@example.com' });
    expect(forgot.statusCode).toBe(200);
    // La respuesta es igual exista o no la cuenta.
    expect((await c.post('/api/auth/forgot', { email: 'nadie@example.com' })).json()).toEqual(forgot.json());

    await new Promise((r) => setTimeout(r, 10));
    expect(ctx.mails).toHaveLength(1);
    const link = ctx.mails[0]!.text.match(/https?:\/\/\S+/)![0];
    const token = tokenFromLink(link);

    const weak = await c.post('/api/auth/reset', { token, password: 'corta' });
    expect(weak.statusCode).toBe(400);
    expect((await c.post('/api/auth/reset', { token, password: 'clave-nueva-larga' })).statusCode).toBe(200);
    expect((await c.post('/api/auth/reset', { token, password: 'clave-nueva-larga-2' })).statusCode).toBe(400);
    expect((await c.login('ana@example.com', 'clave-nueva-larga')).statusCode).toBe(200);
  });

  it('el enlace de recuperación vence a los 30 minutos', async () => {
    await createUser(ctx.db, 'ana@example.com');
    const c = new Client(ctx.app);
    await c.post('/api/auth/forgot', { email: 'ana@example.com' });
    await new Promise((r) => setTimeout(r, 10));
    const token = tokenFromLink(ctx.mails[0]!.text.match(/https?:\/\/\S+/)![0]);
    await ctx.db.query(`update password_resets set expires_at = now() - interval '1 second'`);
    expect((await c.post('/api/auth/reset', { token, password: 'clave-nueva-larga' })).statusCode).toBe(400);
  });
});
