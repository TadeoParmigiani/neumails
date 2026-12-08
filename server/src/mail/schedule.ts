import type { Queryable } from '../db.js';
import { enqueue } from '../jobs/queue.js';

/** Encola la sincronización de las cuentas activas a las que ya les toca (una pendiente por cuenta). */
export async function scheduleDueSyncs(db: Queryable): Promise<number> {
  const { rows } = await db.query<{ id: string }>(
    `select id from mail_accounts
      where status in ('connected', 'syncing', 'error') and next_sync_at <= now()`,
  );
  for (const { id } of rows) {
    await enqueue(db, 'sync-account', { accountId: id }, { dedupeKey: `sync:${id}` });
  }
  return rows.length;
}
