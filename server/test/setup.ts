import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';

// Del .env del proyecto solo se toman las direcciones de la base; lo demás se fija para que los
// tests den igual en cualquier entorno (p. ej. en Codespaces el .env tiene otro origen y cookie Secure).
const envFile = path.resolve(import.meta.dirname, '../../.env');
const fileEnv = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
const pick = (k: string) => process.env[k] ?? fileEnv[k];

const testDb = pick('TEST_DATABASE_URL') ?? 'postgres://organizador:dev@localhost:5432/organizador_test';
process.env.TEST_DATABASE_URL = testDb;
process.env.DATABASE_URL = testDb;
process.env.APP_ORIGIN = 'http://localhost:5173';
process.env.COOKIE_SECURE = 'false';
process.env.TRUST_PROXY = 'false';
