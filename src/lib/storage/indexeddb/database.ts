import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Collection, Score } from '../types'

/**
 * Blobs are stored as-is when the browser allows it. Some engines (e.g. Safari
 * in private browsing) refuse Blobs in IndexedDB, in which case the raw bytes
 * are stored instead.
 */
export type StoredBlob = { blob: Blob } | { buffer: ArrayBuffer; type: string }

export interface PorteeSchema extends DBSchema {
  scores: {
    key: string
    value: Score
    indexes: { 'by-hash': string; 'by-collection': string }
  }
  collections: {
    key: string
    value: Collection
  }
  blobs: {
    key: string
    value: StoredBlob
  }
}

export type PorteeDatabase = IDBPDatabase<PorteeSchema>

const DB_VERSION = 1

export function openPorteeDatabase(name: string): Promise<PorteeDatabase> {
  return openDB<PorteeSchema>(name, DB_VERSION, {
    upgrade(db, oldVersion) {
      // Versioned migrations: add a new `if (oldVersion < N)` block per schema change.
      if (oldVersion < 1) {
        const scores = db.createObjectStore('scores', { keyPath: 'id' })
        scores.createIndex('by-hash', 'file.hash')
        scores.createIndex('by-collection', 'collectionIds', { multiEntry: true })
        db.createObjectStore('collections', { keyPath: 'id' })
        db.createObjectStore('blobs')
      }
    },
    blocking() {
      // Another tab needs a newer schema: release the connection so it can upgrade.
      window.location.reload()
    },
  })
}
