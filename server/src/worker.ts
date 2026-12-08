import { hostname } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { loadConfig } from './config.js';
import { createPool } from './db.js';
import { migrate } from './migrate.js';
import { purgeExpiredSessions } from './auth/sessions.js';
import { enqueue, runOnce, type JobHandler } from './jobs/queue.js';
import { syncAccount } from './mail/accounts.js';
import { createProviders, loadSealer, type MailDeps } from './mail/index.js';
import { scheduleDueSyncs } from './mail/schedule.js';

const config = loadConfig();
const db = createPool(config.databaseUrl);
await migrate(db, console.log);

const mail: MailDeps = {
  db,
  sealer: loadSealer(config),
  providers: createProviders(config),
  syncIntervalSec: config.syncIntervalSec,
};

const workerId = `${hostname()}:${process.pid}`;
let stopping = false;
process.on('SIGTERM', () => (stopping = true));
process.on('SIGINT', () => (stopping = true));

const handlers: Record<string, JobHandler> = {
  'purge-sessions': async () => {
    await purgeExpiredSessions(db, config.security);
    await db.query(`delete from password_resets where expires_at < now() - interval '7 days'`);
    await db.query(`delete from oauth_states where expires_at < now()`);
    await db.query(`delete from jobs where done_at < now() - interval '7 days'`);
  },
  'sync-account': async (job) => {
    const r = await syncAccount(mail, String(job.payload.accountId));
    if (r?.added) console.log(`cuenta ${job.payload.accountId}: ${r.added} correo(s) nuevo(s)`);
  },
};

async function schedulePeriodic() {
  const nextHour = new Date(Date.now() + 60 * 60_000);
  await enqueue(db, 'purge-sessions', {}, { dedupeKey: 'purge-sessions', runAt: nextHour });
  await scheduleDueSyncs(db);
}

console.log(`worker ${workerId} iniciado (sincronización cada ${config.syncIntervalSec} s)`);
let lastSchedule = 0;
while (!stopping) {
  try {
    if (Date.now() - lastSchedule > 15_000) {
      await schedulePeriodic();
      lastSchedule = Date.now();
    }
    const worked = await runOnce(db, workerId, handlers);
    if (!worked) await sleep(1000);
  } catch (err) {
    console.error('error en el worker', err);
    await sleep(5000);
  }
}
await db.end();
