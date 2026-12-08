import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import path from 'node:path';
import type { Config } from './config.js';
import type { Db } from './db.js';
import { HttpError } from './errors.js';
import { createMailer, type Mailer } from './mail.js';
import { registerAuth } from './auth/plugin.js';
import { createProviders, loadSealer, type MailDeps } from './mail/index.js';
import { accountRoutes } from './routes/accounts.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes } from './routes/auth.js';
import { invitationRoutes } from './routes/invitations.js';

export async function buildApp(opts: {
  config: Config;
  db: Db;
  mailer?: Mailer;
  logger?: boolean;
  /** Para tests: proveedores y clave maestra falsos. */
  mail?: Partial<MailDeps>;
}) {
  const { config, db } = opts;
  const mail: MailDeps = {
    db,
    sealer: opts.mail?.sealer ?? loadSealer(config),
    providers: opts.mail?.providers ?? createProviders(config),
    syncIntervalSec: config.syncIntervalSec,
  };
  const app = Fastify({
    logger: opts.logger ?? true,
    trustProxy: config.trustProxy,
    bodyLimit: 1024 * 1024,
  });
  const mailer = opts.mailer ?? createMailer(config.smtpUrl, config.mailFrom, app.log);

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        frameAncestors: ["'none'"],
      },
    },
    referrerPolicy: { policy: 'no-referrer' },
  });
  await app.register(cookie);
  await app.register(rateLimit, { global: false });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) {
      return reply.status(err.statusCode).send({ error: err.message, code: err.code });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) {
      return reply.status(status).send({ error: (err as Error).message });
    }
    req.log.error({ err }, 'error no controlado');
    return reply.status(500).send({ error: 'Error interno.' });
  });

  registerAuth(app, db, config);
  authRoutes(app, db, config, mailer);
  invitationRoutes(app, db, config);
  adminRoutes(app, db, config, mailer);
  accountRoutes(app, config, mail);

  app.get('/api/health', async () => {
    await db.query('select 1');
    return { ok: true };
  });

  // En producción la API también sirve el frontend compilado (un solo origen).
  if (config.webDistDir) {
    await app.register(fastifyStatic, { root: path.resolve(config.webDistDir), wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.method !== 'GET') {
        return reply.status(404).send({ error: 'No encontrado.' });
      }
      return reply.sendFile('index.html');
    });
  }

  return app;
}
