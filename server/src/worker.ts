import { hostname } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { loadConfig } from './config.js';
import { createPool } from './db.js';
import { migrate } from './migrate.js';
import { purgeExpiredSessions } from './auth/sessions.js';
import { enqueue, runOnce, type JobHandler } from './jobs/queue.js';

const config = loadConfig();
const db = createPool(config.databaseUrl);
await migrate(db, console.log);

const workerId = `${hostname()}:${process.pid}`;
let stopping = false;
process.on('SIGTERM', () => (stopping = true));
process.on('SIGINT', () => (stopping = true));

const handlers: Record<string, JobHandler> = {
  'purge-sessions': async () => {
    await purgeExpiredSessions(db, config.security);
    await db.query(`delete from password_resets where expires_at < now() - interval '7 days'`);
    await db.query(`delete from jobs where done_at < now() - interval '7 days'`);
  },
  // Fase 2: 'sync-account' (history.list de Gmail / delta de Graph cada 1-2 min).
};

/** Tareas periódicas: se reencolan con dedupeKey para que haya una sola pendiente. */
async function schedulePeriodic() {
  const nextHour = new Date(Date.now() + 60 * 60_000);
  await enqueue(db, 'purge-sessions', {}, { dedupeKey: 'purge-sessions', runAt: nextHour });
}

console.log(`worker ${workerId} iniciado`);
let lastSchedule = 0;
while (!stopping) {
  try {
    if (Date.now() - lastSchedule > 60_000) {
      await schedulePeriodic();
      lastSchedule = Date.now();
    }
    const worked = await runOnce(db, workerId, handlers);
    if (!worked) await sleep(2000);
  } catch (err) {
    console.error('error en el worker', err);
    await sleep(5000);
  }
}
await db.end();
