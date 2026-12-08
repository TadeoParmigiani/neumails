import { existsSync } from 'node:fs';
import path from 'node:path';

// Usa el mismo .env del proyecto (no pisa variables ya definidas).
const envFile = path.resolve(import.meta.dirname, '../../.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

process.env.DATABASE_URL ??= 'postgres://organizador:dev@localhost:5432/organizador_test';
process.env.TEST_DATABASE_URL ??= 'postgres://organizador:dev@localhost:5432/organizador_test';
process.env.APP_ORIGIN ??= 'http://localhost:5173';
