import { MemoryDbStore } from './memory-store.js';
import type { DbStore } from './types.js';

let singletonDb: DbStore | null = null;

/**
 * NOTE: Provisioned Firebase project `strange-outcome-l6rpq` is currently
 * Google-hosted (Starter Tier), where server-side `firebase-admin` Firestore
 * access is unavailable until upgraded to a user-owned project with
 * `roles/datastore.user`. Until upgraded, this returns the in-memory store
 * and surfaces `storageMode: 'ephemeral-preview'` explicitly in API responses.
 */
export function getStorageMode(): 'firestore' | 'ephemeral-preview' {
  return 'ephemeral-preview';
}

export function getDbStore(): DbStore {
  if (!singletonDb) {
    singletonDb = new MemoryDbStore();
  }
  return singletonDb;
}
