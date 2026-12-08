import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { syncAccount } from '../src/mail/accounts.js';
import type { MailDeps } from '../src/mail/index.js';
import { scheduleDueSyncs } from '../src/mail/schedule.js';
import { CursorExpired, ProviderError, ReauthRequired } from '../src/mail/types.js';
import { challengeOf, FakeProvider } from './fake-provider.js';
import { Client, createUser, setup, teardown, type Ctx } from './helpers.js';

let ctx: Ctx;
let google: FakeProvider;
let ana: Client;
let mail: MailDeps;

beforeEach(async () => {
  if (ctx) await teardown(ctx);
  google = new FakeProvider('google');
  ctx = await setup({ google });
  mail = { db: ctx.db, sealer: ctx.sealer, providers: { google }, syncIntervalSec: 90 };
  await createUser(ctx.db, 'ana@example.com');
  ana = new Client(ctx.app);
  await ana.login('ana@example.com');
});
afterAll(() => teardown(ctx));

/** Recorre el OAuth completo como lo haría el navegador. */
async function connect(client: Client, body: Record<string, unknown> = {}) {
  const start = await client.post('/api/oauth/google/start', body);
  expect(start.statusCode).toBe(200);
  const state = new URL(start.json().url).searchParams.get('state')!;
  return client.post('/api/oauth/google/callback', { state, code: 'codigo' });
}

async function account() {
  return (await ctx.db.query('select * from mail_accounts')).rows[0];
}

describe('conectar una cuenta', () => {
  it('usa PKCE y state, guarda los tokens cifrados y no trae correos viejos', async () => {
    google.receive('Correo viejo', new Date(Date.now() - 86400_000));
    const res = await connect(ana);
    expect(res.statusCode).toBe(200);
    expect(res.json().account.email).toBe('ana@gmail.com');

    // PKCE S256: el challenge enviado corresponde al verifier usado al canjear el código.
    expect(google.lastAuth!.codeChallenge).toBe(challengeOf(google.lastVerifier!));
    expect(google.lastAuth!.redirectUri).toBe('http://localhost:5173/oauth/callback/google');

    const a = await account();
    expect(a.status).toBe('syncing');
    expect(a.refresh_token_enc).not.toContain('refresh-1');
    expect(ctx.sealer.open(a.refresh_token_enc, `${a.id}:refresh`)).toBe('refresh-1');

    await syncAccount(mail, a.id);
    expect((await ctx.db.query('select count(*)::int as n from messages')).rows[0].n).toBe(0);
    expect((await account()).status).toBe('connected');
  });

  it('el state es de un solo uso y solo vale para la sesión que lo pidió', async () => {
    const start = await ana.post('/api/oauth/google/start');
    const state = new URL(start.json().url).searchParams.get('state')!;

    await createUser(ctx.db, 'beto@example.com');
    const beto = new Client(ctx.app);
    await beto.login('beto@example.com');
    expect((await beto.post('/api/oauth/google/callback', { state, code: 'x' })).statusCode).toBe(400);
    // Quedó consumido aunque lo haya usado otra sesión.
    expect((await ana.post('/api/oauth/google/callback', { state, code: 'x' })).statusCode).toBe(400);
  });

  it('informa si la organización exige aprobación del administrador', async () => {
    const start = await ana.post('/api/oauth/google/start');
    const state = new URL(start.json().url).searchParams.get('state')!;
    const res = await ana.post('/api/oauth/google/callback', {
      state,
      error: 'access_denied',
      errorDescription: 'AADSTS90094: Admin consent is required',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/administrador/);
  });

  it('rechaza proveedores no configurados', async () => {
    expect((await ana.post('/api/oauth/microsoft/start')).statusCode).toBe(400);
    const list = (await ana.get('/api/accounts')).json();
    expect(list.providers).toEqual({ google: true, microsoft: false });
  });
});

describe('sincronización', () => {
  it('guarda solo metadatos de los correos nuevos, sin duplicar', async () => {
    await connect(ana);
    const a = await account();
    google.receive('Pedido 1');
    google.receive('Pedido 2');
    expect(await syncAccount(mail, a.id)).toEqual({ added: 2 });
    expect(await syncAccount(mail, a.id)).toEqual({ added: 0 });

    const list = (await ana.get('/api/messages')).json().messages;
    expect(list.map((m: { subject: string }) => m.subject).sort()).toEqual(['Pedido 1', 'Pedido 2']);
    expect(list[0]).toMatchObject({ accountEmail: 'ana@gmail.com', fromEmail: 'soporte@atomik.com.ar' });
  });

  it('renueva el access token vencido y guarda el refresh token rotado', async () => {
    await connect(ana);
    const a = await account();
    await ctx.db.query(`update mail_accounts set access_token_expires_at = now() - interval '1 minute'`);
    google.receive('Hola');
    await syncAccount(mail, a.id);
    expect(google.refreshCalls).toBe(1);
    expect(google.accessTokensSeen.at(-1)).toBe('access-r1');
    const after = await account();
    expect(ctx.sealer.open(after.refresh_token_enc, `${a.id}:refresh`)).toBe('refresh-r1');
  });

  it('pasa a "Requiere reautorización" si el permiso fue revocado, y se puede reautorizar', async () => {
    await connect(ana);
    const a = await account();
    google.failNext = new ReauthRequired('invalid_grant');
    await syncAccount(mail, a.id);
    expect((await account()).status).toBe('reauth_required');
    expect(await scheduleDueSyncs(ctx.db)).toBe(0); // ya no se sincroniza

    // Lo que llegó mientras tanto se recupera al reautorizar (se conserva el cursor).
    google.receive('Llegó mientras tanto');
    expect((await connect(ana, { accountId: a.id })).statusCode).toBe(200);
    expect((await account()).status).toBe('connected');
    expect(await syncAccount(mail, a.id)).toEqual({ added: 1 });
  });

  it('al reautorizar con otra cuenta de correo, lo rechaza', async () => {
    await connect(ana);
    const a = await account();
    google.email = 'otra@gmail.com';
    const res = await connect(ana, { accountId: a.id });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/otra@gmail.com/);
  });

  it('marca "Con error" tras 3 fallos seguidos y espera cada vez más', async () => {
    await connect(ana);
    const a = await account();
    for (let i = 0; i < 3; i++) {
      google.failNext = new ProviderError('Servicio no disponible', 503);
      await syncAccount(mail, a.id);
    }
    const after = await account();
    expect(after.status).toBe('error');
    expect(after.last_error).toMatch(/no disponible/);
    expect(after.next_sync_at.getTime()).toBeGreaterThan(Date.now() + 300_000);

    await syncAccount(mail, a.id);
    expect((await account()).status).toBe('connected');
  });

  it('si el cursor venció, toma uno nuevo', async () => {
    await connect(ana);
    const a = await account();
    google.receive('Perdido');
    google.failNext = new CursorExpired('viejo');
    await syncAccount(mail, a.id);
    const after = await account();
    expect(after.status).toBe('connected');
    expect(after.sync_cursor).toBe('1');
    expect(after.last_error).toMatch(/reinició/);
  });
});

describe('desconectar y privacidad', () => {
  it('desconectar revoca el permiso, borra los tokens y conserva los correos', async () => {
    await connect(ana);
    const a = await account();
    google.receive('Uno');
    await syncAccount(mail, a.id);

    expect((await ana.post(`/api/accounts/${a.id}/disconnect`)).statusCode).toBe(200);
    expect(google.revoked).toEqual(['refresh-1']);
    const after = await account();
    expect(after).toMatchObject({ status: 'disconnected', refresh_token_enc: null, access_token_enc: null });
    expect((await ana.get('/api/messages')).json().messages).toHaveLength(1);

    expect((await ana.delete(`/api/accounts/${a.id}`)).statusCode).toBe(200);
    expect((await ana.get('/api/messages')).json().messages).toHaveLength(0);
  });

  it('nadie ve ni toca las cuentas de otro, tampoco el Administrador', async () => {
    await connect(ana);
    const a = await account();
    google.receive('Privado');
    await syncAccount(mail, a.id);

    await createUser(ctx.db, 'admin@example.com', 'admin');
    const admin = new Client(ctx.app);
    await admin.login('admin@example.com');
    expect((await admin.get('/api/accounts')).json().accounts).toHaveLength(0);
    expect((await admin.get('/api/messages')).json().messages).toHaveLength(0);
    expect((await admin.post(`/api/accounts/${a.id}/disconnect`)).statusCode).toBe(404);
    expect((await admin.post(`/api/accounts/${a.id}/sync`)).statusCode).toBe(404);
    expect((await admin.delete(`/api/accounts/${a.id}`)).statusCode).toBe(404);
  });
});
