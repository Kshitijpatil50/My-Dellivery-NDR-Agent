import { randomUUID } from 'node:crypto';
import type express from 'express';
import { getDbStore } from './index.js';
import { MemoryDbStore } from './memory-store.js';

export const REDIS_STATE_KEY = 'ndr:state';
export const REDIS_LOCK_KEY = 'ndr:lock';
export const REDIS_LOCK_TTL_MS = 60_000;
export const REDIS_LOCK_WAIT_MS = 25_000;
const REDIS_LOCK_RETRY_MS = 100;
const REDIS_FETCH_TIMEOUT_MS = 10_000;

const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

export interface RedisRestConfig {
  url: string;
  token: string;
}

export interface SerializedMemoryStore {
  conversations: Array<[string, unknown]>;
  messages: Array<[string, unknown]>;
  timeline: Array<[string, unknown]>;
  shipments: Array<[string, unknown]>;
  idempotency: Array<[string, unknown]>;
  rateBuckets: Array<[string, unknown]>;
  suppressions: Array<[string, unknown]>;
  webhooks: Array<[string, unknown]>;
  llmUsage: unknown[];
  cursors: Array<[string, unknown]>;
}

export function getRedisConfig(): RedisRestConfig | null {
  const url = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').trim();
  const token = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (!url || !token) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  } catch {
    return null;
  }
  return { url: url.replace(/\/+$/, ''), token };
}

export function hasRedisConfig(): boolean {
  return getRedisConfig() !== null;
}

export function serializeMemoryStore(store: MemoryDbStore): SerializedMemoryStore {
  return {
    conversations: Array.from(store.conversations.entries()),
    messages: Array.from(store.messages.entries()),
    timeline: Array.from(store.timeline.entries()),
    shipments: Array.from(store.shipments.entries()),
    idempotency: Array.from(store.idempotency.entries()),
    rateBuckets: Array.from(store.rateBuckets.entries()),
    suppressions: Array.from(store.suppressions.entries()),
    webhooks: Array.from(store.webhooks.entries()),
    llmUsage: Array.isArray(store.llmUsage) ? store.llmUsage : [],
    cursors: Array.from(store.cursors.entries()),
  };
}

export function restoreMemoryStore(store: MemoryDbStore, raw: unknown): void {
  store.clear();
  if (!raw || typeof raw !== 'object') return;
  const data = raw as Partial<SerializedMemoryStore>;
  const restoreMap = <K, V>(entries: unknown): Map<K, V> =>
    Array.isArray(entries) ? new Map(entries as Array<[K, V]>) : new Map();

  store.conversations = restoreMap(data.conversations);
  store.messages = restoreMap(data.messages);
  store.timeline = restoreMap(data.timeline);
  store.shipments = restoreMap(data.shipments);
  store.idempotency = restoreMap(data.idempotency);
  store.rateBuckets = restoreMap(data.rateBuckets);
  store.suppressions = restoreMap(data.suppressions);
  store.webhooks = restoreMap(data.webhooks);
  store.llmUsage = Array.isArray(data.llmUsage) ? (data.llmUsage as MemoryDbStore['llmUsage']) : [];
  store.cursors = restoreMap(data.cursors);
}

async function redisCommand<T = unknown>(config: RedisRestConfig, command: string[]): Promise<T> {
  const response = await fetch(config.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(REDIS_FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Redis REST error: HTTP ${response.status}`);
  }
  const payload = (await response.json()) as { result?: T; error?: string };
  if (typeof payload.error === 'string' && payload.error.length > 0) {
    throw new Error(`Redis command failed: ${payload.error}`);
  }
  return payload.result as T;
}

async function loadState(config: RedisRestConfig, store: MemoryDbStore): Promise<void> {
  const raw = await redisCommand<string | null>(config, ['GET', REDIS_STATE_KEY]);
  if (!raw) {
    store.clear();
    return;
  }
  const parsed: unknown = JSON.parse(raw);
  restoreMemoryStore(store, parsed);
}

async function saveState(config: RedisRestConfig, store: MemoryDbStore): Promise<void> {
  const serialized = JSON.stringify(serializeMemoryStore(store));
  await redisCommand<string>(config, ['SET', REDIS_STATE_KEY, serialized]);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function acquireLock(
  config: RedisRestConfig,
  token: string,
  waitMs = REDIS_LOCK_WAIT_MS
): Promise<boolean> {
  const deadline = Date.now() + waitMs;
  while (true) {
    const result = await redisCommand<string | null>(config, [
      'SET',
      REDIS_LOCK_KEY,
      token,
      'NX',
      'PX',
      String(REDIS_LOCK_TTL_MS),
    ]);
    if (result === 'OK') return true;
    const remaining = deadline - Date.now();
    if (remaining <= 0) return false;
    await sleep(Math.min(REDIS_LOCK_RETRY_MS, remaining));
  }
}

async function releaseLock(config: RedisRestConfig, token: string): Promise<void> {
  await redisCommand<number>(config, ['EVAL', RELEASE_LOCK_LUA, '1', REDIS_LOCK_KEY, token]);
}

function requiresWriteLock(req: express.Request): boolean {
  if (req.method !== 'GET') return true;
  return req.path === '/selftest' || req.path.startsWith('/selftest/');
}

export async function persistState(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  const config = getRedisConfig();
  if (!config) {
    next();
    return;
  }

  const db = getDbStore();
  if (!(db instanceof MemoryDbStore)) {
    next();
    return;
  }

  const needsLock = requiresWriteLock(req);
  const lockToken = needsLock ? randomUUID() : '';
  let lockHeld = false;

  try {
    if (needsLock) {
      const acquired = await acquireLock(config, lockToken);
      if (!acquired) {
        res.status(503).json({ error: 'Database lock timeout. Please retry.' });
        return;
      }
      lockHeld = true;
    }

    await loadState(config, db);
  } catch (err) {
    if (lockHeld) {
      lockHeld = false;
      try {
        await releaseLock(config, lockToken);
      } catch (releaseErr) {
        console.error(
          '[redis-snapshot] Failed to release lock after error:',
          releaseErr instanceof Error ? releaseErr.message : 'unknown'
        );
      }
    }
    console.error(
      '[redis-snapshot] Failed to prepare request state:',
      err instanceof Error ? err.message : 'unknown'
    );
    res.status(500).json({ error: 'Failed to load persistent state.' });
    return;
  }

  if (!needsLock) {
    next();
    return;
  }

  let finalized = false;
  const origEnd = res.end.bind(res);

  const onClose = () => {
    if (!finalized && lockHeld) {
      finalized = true;
      lockHeld = false;
      void releaseLock(config, lockToken).catch((err) => {
        console.error(
          '[redis-snapshot] Failed to release lock on disconnect:',
          err instanceof Error ? err.message : 'unknown'
        );
      });
    }
  };
  res.once('close', onClose);

  res.end = ((...args: Parameters<typeof res.end>) => {
    if (finalized) {
      return origEnd(...args);
    }
    finalized = true;
    res.off('close', onClose);

    void (async () => {
      let nextArgs = args;
      try {
        await saveState(config, db);
      } catch (err) {
        console.error(
          '[redis-snapshot] Failed to save state:',
          err instanceof Error ? err.message : 'unknown'
        );
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          nextArgs = [
            JSON.stringify({ error: 'Failed to persist state.' }),
            'utf8',
          ] as unknown as Parameters<typeof res.end>;
        }
      } finally {
        if (lockHeld) {
          lockHeld = false;
          try {
            await releaseLock(config, lockToken);
          } catch (releaseErr) {
            console.error(
              '[redis-snapshot] Failed to release lock:',
              releaseErr instanceof Error ? releaseErr.message : 'unknown'
            );
          }
        }
      }
      origEnd(...nextArgs);
    })();

    return res;
  }) as typeof res.end;

  next();
}
