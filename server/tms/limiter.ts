import type { DbStore } from '../db/types.js';

export interface LimiterOptions {
  capacity?: number;
  refillPerMinute?: number;
  maxWaitMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Distributed token bucket backed by DbStore.consumeRateToken (Firestore transaction).
 * Never sleeps while holding a DB transaction open.
 */
export async function acquireRateToken(
  db: DbStore,
  keyHash: string,
  opts: LimiterOptions = {}
): Promise<void> {
  const capacity = opts.capacity ?? 25;
  const refillPerMinute = opts.refillPerMinute ?? 25;
  const maxWaitMs = opts.maxWaitMs ?? 15_000;
  const sleep = opts.sleep ?? defaultSleep;
  const now = opts.now ?? (() => Date.now());

  const deadline = now() + maxWaitMs;
  while (true) {
    const result = await db.consumeRateToken(keyHash, {
      capacity,
      refillPerMinute,
      nowMs: now(),
    });
    if (result.allowed) return;

    const remaining = deadline - now();
    if (remaining <= 0) {
      throw new Error(`TMS rate limiter timeout waiting for token (key=${keyHash.slice(0, 8)})`);
    }
    const sleepMs = Math.min(Math.max(50, result.waitMs), remaining, 3_000);
    await sleep(sleepMs);
  }
}
