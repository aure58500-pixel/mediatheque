import { openPorteeDatabase } from './indexeddb/database'
import { IndexedDbBlobStore } from './indexeddb/IndexedDbBlobStore'
import { IndexedDbLibraryStorage } from './indexeddb/IndexedDbLibraryStorage'
import type { LibraryStorage } from './types'

export type * from './types'
export { StorageError, describeStorageError, isQuotaError } from './errors'

const DATABASE_NAME = 'portee'

/**
 * Single place where the storage backend is chosen.
 * To plug a server later, return an implementation of `LibraryStorage`
 * that calls the API (and, for instance, an S3 `BlobStore`) from here.
 */
export function createLibraryStorage(): LibraryStorage {
  const db = openPorteeDatabase(DATABASE_NAME)
  // Avoid an unhandled rejection before the first query awaits the promise.
  db.catch(() => undefined)
  return new IndexedDbLibraryStorage(db, new IndexedDbBlobStore(db))
}
