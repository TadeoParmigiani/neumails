import type { Queryable } from '../db.js';

export interface Job {
  id: string;
  kind: string;
  payload: Record<string, unknown>;
  attempts: number;
  maxAttempts: number;
}

export type JobHandler = (job: Job) => Promise<void>;

/** Encola un trabajo. Con dedupeKey, si ya hay uno pendiente igual no se duplica. */
export async function enqueue(
  db: Queryable,
  kind: string,
  payload: Record<string, unknown> = {},
  opts: { runAt?: Date; dedupeKey?: string; maxAttempts?: number } = {},
): Promise<void> {
  await db.query(
    `insert into jobs (kind, payload, run_at, dedupe_key, max_attempts)
     values ($1, $2, coalesce($3, now()), $4, coalesce($5, 5))
     on conflict (dedupe_key) where done_at is null and failed_at is null do nothing`,
    [kind, payload, opts.runAt ?? null, opts.dedupeKey ?? null, opts.maxAttempts ?? null],
  );
}

/** Toma el próximo trabajo listo. Un trabajo bloqueado hace más de 10 min se considera abandonado. */
export async function claimJob(db: Queryable, workerId: string): Promise<Job | null> {
  const { rows } = await db.query(
    `update jobs set locked_at = now(), locked_by = $1, attempts = attempts + 1
      where id = (
        select id from jobs
         where done_at is null and failed_at is null and run_at <= now()
           and (locked_at is null or locked_at < now() - interval '10 minutes')
         order by run_at
         for update skip locked
         limit 1)
      returning id, kind, payload, attempts, max_attempts`,
    [workerId],
  );
  const r = rows[0];
  return r ? { id: r.id, kind: r.kind, payload: r.payload, attempts: r.attempts, maxAttempts: r.max_attempts } : null;
}

export async function completeJob(db: Queryable, id: string) {
  await db.query('update jobs set done_at = now(), locked_at = null where id = $1', [id]);
}

/** Reintento con espera exponencial (30 s, 1 min, 2 min…, máx. 1 h); al agotar intentos queda como fallido. */
export async function failJob(db: Queryable, job: Job, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (job.attempts >= job.maxAttempts) {
    await db.query('update jobs set failed_at = now(), locked_at = null, last_error = $2 where id = $1', [job.id, message]);
  } else {
    const delaySec = Math.min(3600, 30 * 2 ** (job.attempts - 1));
    await db.query(
      `update jobs set locked_at = null, last_error = $2, run_at = now() + make_interval(secs => $3::double precision) where id = $1`,
      [job.id, message, delaySec],
    );
  }
}

/** Procesa un trabajo si hay alguno. Devuelve true si procesó algo. */
export async function runOnce(db: Queryable, workerId: string, handlers: Record<string, JobHandler>): Promise<boolean> {
  const job = await claimJob(db, workerId);
  if (!job) return false;
  const handler = handlers[job.kind];
  try {
    if (!handler) throw new Error(`No hay handler para el trabajo "${job.kind}"`);
    await handler(job);
    await completeJob(db, job.id);
  } catch (err) {
    await failJob(db, job, err);
  }
  return true;
}
