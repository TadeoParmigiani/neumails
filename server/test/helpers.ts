import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createPool, type Db } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { randomBytes } from 'node:crypto';
import type { MailProvider, ProviderId } from '../src/mail/types.js';
import { Sealer } from '../src/security/crypto.js';
import { hashPassword } from '../src/security/passwords.js';

export const ORIGIN = 'http://localhost:5173';
export const PASSWORD = 'una-clave-bien-larga';

export interface Ctx {
  app: FastifyInstance;
  db: Db;
  mails: { to: string; subject: string; text: string }[];
  sealer: Sealer;
}

export async function setup(providers: Partial<Record<ProviderId, MailProvider>> = {}): Promise<Ctx> {
  const config = loadConfig();
  // Los tests borran el esquema entero: solo en una base de pruebas.
  if (!new URL(config.databaseUrl).pathname.endsWith('_test')) {
    throw new Error(`Los tests solo corren en una base cuyo nombre termine en _test (TEST_DATABASE_URL): ${config.databaseUrl}`);
  }
  const db = createPool(config.databaseUrl);
  await db.query('drop schema public cascade; create schema public;');
  await migrate(db);
  const mails: Ctx['mails'] = [];
  const sealer = Sealer.fromKey(randomBytes(32));
  const app = await buildApp({
    config,
    db,
    logger: false,
    mail: { sealer, providers },
    mailer: { send: async (to, subject, text) => void mails.push({ to, subject, text }) },
  });
  return { app, db, mails, sealer };
}

export async function teardown(ctx: Ctx) {
  await ctx.app.close();
  await ctx.db.end();
}

export async function createUser(db: Db, email: string, role: 'admin' | 'operator' = 'operator', name = email) {
  const { rows } = await db.query(
    'insert into users (email, name, role, password_hash) values ($1, $2, $3, $4) returning id',
    [email, name, role, await hashPassword(PASSWORD)],
  );
  return rows[0].id as string;
}

/** Cliente que conserva la cookie de sesión y manda el token CSRF, como el navegador. */
export class Client {
  cookie?: string;
  csrf?: string;
  constructor(private app: FastifyInstance) {}

  async request(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await this.app.inject({
      method,
      url,
      payload: body as object | undefined,
      headers: {
        origin: ORIGIN,
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...(this.csrf ? { 'x-csrf-token': this.csrf } : {}),
        ...headers,
      },
    });
    this.storeCookie(res);
    return res;
  }

  private storeCookie(res: LightMyRequestResponse) {
    const c = res.cookies.find((c) => c.name === 'sid');
    if (!c) return;
    this.cookie = c.value ? `sid=${c.value}` : undefined;
    if (!c.value) this.csrf = undefined;
  }

  async login(email: string, password = PASSWORD) {
    const res = await this.request('POST', '/api/auth/login', { email, password });
    if (res.statusCode === 200) await this.refreshCsrf();
    return res;
  }

  async refreshCsrf() {
    const me = await this.request('GET', '/api/auth/me');
    this.csrf = me.json().csrfToken;
    return me;
  }

  get = (url: string) => this.request('GET', url);
  post = (url: string, body?: unknown) => this.request('POST', url, body ?? {});
  patch = (url: string, body?: unknown) => this.request('PATCH', url, body ?? {});
  delete = (url: string) => this.request('DELETE', url);
}

export function tokenFromLink(link: string) {
  return new URL(link).hash.replace('#t=', '');
}
