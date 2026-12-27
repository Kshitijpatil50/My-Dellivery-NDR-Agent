import { MemoryDbStore } from './memory-store.js';
import { hasRedisConfig } from './redis-snapshot.js';
import type { DbStore } from './types.js';

let singletonDb: DbStore | null = null;

/**
 * Uses MemoryDbStore directly in local preview, or hydrates/persists it as a
 * single Upstash Redis snapshot via `persistState` when KV/Upstash REST env
 * vars are set (reporting `storage_mode: 'redis-snapshot'`).
 */
export function getStorageMode(): 'firestore' | 'redis-snapshot' | 'ephemeral-preview' {
  if (hasRedisConfig()) return 'redis-snapshot';
  return 'ephemeral-preview';
}

export function getDbStore(): DbStore {
  if (!singletonDb) {
    singletonDb = new MemoryDbStore();
  }
  return singletonDb;
}
