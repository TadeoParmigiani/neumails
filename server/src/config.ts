import { z } from 'zod';

const bool = z
  .enum(['true', 'false', ''])
  .optional()
  .transform((v) => v === 'true');

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  DATABASE_URL: z.string().min(1),
  TEST_DATABASE_URL: z.string().optional(),
  APP_ORIGIN: z.string().url(),
  API_PORT: z.coerce.number().int().default(3000),
  COOKIE_SECURE: bool,
  TRUST_PROXY: bool,
  MASTER_KEY_FILE: z.string().optional(),
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().default('Organizador <no-reply@example.com>'),
  WEB_DIST_DIR: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  MICROSOFT_CLIENT_ID: z.string().optional(),
  MICROSOFT_CLIENT_SECRET: z.string().optional(),
  SYNC_INTERVAL_SECONDS: z.coerce.number().int().min(30).default(90),
});

function oauthClient(id: string | undefined, secret: string | undefined) {
  return id && secret ? { clientId: id, clientSecret: secret } : undefined;
}

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const e = schema.parse(env);
  const isTest = e.NODE_ENV === 'test';
  return {
    env: e.NODE_ENV,
    databaseUrl: isTest && e.TEST_DATABASE_URL ? e.TEST_DATABASE_URL : e.DATABASE_URL,
    appOrigin: new URL(e.APP_ORIGIN).origin,
    port: e.API_PORT,
    cookieSecure: e.COOKIE_SECURE,
    trustProxy: e.TRUST_PROXY,
    masterKeyFile: e.MASTER_KEY_FILE,
    smtpUrl: e.SMTP_URL || undefined,
    mailFrom: e.MAIL_FROM,
    webDistDir: e.WEB_DIST_DIR,
    google: oauthClient(e.GOOGLE_CLIENT_ID, e.GOOGLE_CLIENT_SECRET),
    microsoft: oauthClient(e.MICROSOFT_CLIENT_ID, e.MICROSOFT_CLIENT_SECRET),
    syncIntervalSec: e.SYNC_INTERVAL_SECONDS,
    security: {
      sessionIdleMs: 30 * 60_000, // 30 min de inactividad
      sessionAbsoluteMs: 12 * 60 * 60_000, // 12 h en total
      maxFailedLogins: 5,
      lockoutMs: 15 * 60_000,
      passwordResetTtlMs: 30 * 60_000, // enlace de un solo uso, 30 min
      invitationTtlMs: 72 * 60 * 60_000,
      minPasswordLength: 12,
    },
  };
}
