import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from './db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
// src/ -> ../migrations ; dist/src/ -> ../migrations (se copian en el build)
const MIGRATIONS_DIR = path.resolve(here, '..', 'migrations');

/** Aplica, en orden, las migraciones .sql que aún no se aplicaron. */
export async function migrate(db: Db, log: (m: string) => void = () => {}) {
  await db.query(`create table if not exists schema_migrations (
    name text primary key,
    applied_at timestamptz not null default now()
  )`);
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
  const { rows } = await db.query<{ name: string }>('select name from schema_migrations');
  const applied = new Set(rows.map((r) => r.name));
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
    const client = await db.connect();
    try {
      await client.query('begin');
      // Evita que dos procesos migren a la vez.
      await client.query('select pg_advisory_xact_lock(727274)');
      const again = await client.query('select 1 from schema_migrations where name = $1', [file]);
      if (again.rowCount === 0) {
        await client.query(sql);
        await client.query('insert into schema_migrations (name) values ($1)', [file]);
        log(`migración aplicada: ${file}`);
      }
      await client.query('commit');
    } catch (err) {
      await client.query('rollback');
      throw err;
    } finally {
      client.release();
    }
  }
}
