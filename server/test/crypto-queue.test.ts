import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enqueue, runOnce } from '../src/jobs/queue.js';
import { Sealer } from '../src/security/crypto.js';
import { setup, teardown, type Ctx } from './helpers.js';

describe('Sealer (AES-256-GCM)', () => {
  const sealer = Sealer.fromKey(randomBytes(32));

  it('cifra y descifra', () => {
    const sealed = sealer.seal('refresh-token-secreto', 'cuenta-1');
    expect(sealed).not.toContain('secreto');
    expect(sealer.open(sealed, 'cuenta-1')).toBe('refresh-token-secreto');
  });

  it('falla con otra fila (AAD), datos alterados u otra clave', () => {
    const sealed = sealer.seal('x', 'cuenta-1');
    expect(() => sealer.open(sealed, 'cuenta-2')).toThrow();
    const parts = sealed.split('.');
    parts[3] = Buffer.from('y').toString('base64url');
    expect(() => sealer.open(parts.join('.'), 'cuenta-1')).toThrow();
    expect(() => Sealer.fromKey(randomBytes(32)).open(sealed, 'cuenta-1')).toThrow();
  });
});

describe('cola de trabajos', () => {
  let ctx: Ctx;
  beforeAll(async () => (ctx = await setup()));
  afterAll(() => teardown(ctx));

  it('no duplica trabajos pendientes con la misma clave y reintenta los que fallan', async () => {
    await enqueue(ctx.db, 'probar', { n: 1 }, { dedupeKey: 'k' });
    await enqueue(ctx.db, 'probar', { n: 2 }, { dedupeKey: 'k' });
    expect((await ctx.db.query('select count(*)::int as n from jobs')).rows[0].n).toBe(1);

    let calls = 0;
    const handlers = { probar: async () => { calls++; throw new Error('falló'); } };
    expect(await runOnce(ctx.db, 'w', handlers)).toBe(true);
    const { rows } = await ctx.db.query('select attempts, last_error, run_at > now() as later, done_at from jobs');
    expect(rows[0]).toMatchObject({ attempts: 1, last_error: 'falló', later: true, done_at: null });
    // No está listo todavía (espera de reintento).
    expect(await runOnce(ctx.db, 'w', handlers)).toBe(false);
    expect(calls).toBe(1);
  });
});
