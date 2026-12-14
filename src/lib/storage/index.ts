import { openPorteeDatabase } from './indexeddb/database'
import { IndexedDbBlobStore } from './indexeddb/IndexedDbBlobStore'
import { IndexedDbLibraryStorage } from './indexeddb/IndexedDbLibraryStorage'
import type { LibraryStorage } from './types'

export type * from './types'
export { StorageError, describeStorageError, isQuotaError } from './errors'

const DATABASE_NAME = 'portee'

/**
 * Storage of the local edition (this browser). The cloud edition provides
 * `CloudScoreStorage` through `StorageProvider` instead (lib/cloud/session.tsx).
 */
export function createLibraryStorage(): LibraryStorage {
  const db = openPorteeDatabase(DATABASE_NAME)
  // Avoid an unhandled rejection before the first query awaits the promise.
  db.catch(() => undefined)
  return new IndexedDbLibraryStorage(db, new IndexedDbBlobStore(db))
}
