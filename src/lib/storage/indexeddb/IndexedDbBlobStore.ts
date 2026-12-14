import { toStorageError } from '../errors'
import type { BlobStore } from '../types'
import type { PorteeDatabase, StoredBlob } from './database'

export class IndexedDbBlobStore implements BlobStore {
  private readonly db: Promise<PorteeDatabase>

  constructor(db: Promise<PorteeDatabase>) {
    this.db = db
  }

  async put(key: string, blob: Blob): Promise<void> {
    const db = await this.db
    try {
      await db.put('blobs', { blob }, key)
    } catch (error) {
      if (toStorageError(error).code === 'quota-exceeded') throw toStorageError(error)
      // Fallback for engines that cannot persist Blob objects.
      try {
        const buffer = await blob.arrayBuffer()
        await db.put('blobs', { buffer, type: blob.type }, key)
      } catch (fallbackError) {
        throw toStorageError(fallbackError)
      }
    }
  }

  async get(key: string): Promise<Blob | null> {
    const db = await this.db
    try {
      const stored = await db.get('blobs', key)
      return stored ? toBlob(stored) : null
    } catch (error) {
      throw toStorageError(error)
    }
  }

  async delete(keys: string[]): Promise<void> {
    if (keys.length === 0) return
    const db = await this.db
    try {
      const tx = db.transaction('blobs', 'readwrite')
      await Promise.all([...keys.map((key) => tx.store.delete(key)), tx.done])
    } catch (error) {
      throw toStorageError(error)
    }
  }

  async clear(): Promise<void> {
    const db = await this.db
    try {
      await db.clear('blobs')
    } catch (error) {
      throw toStorageError(error)
    }
  }
}

function toBlob(stored: StoredBlob): Blob {
  return 'blob' in stored ? stored.blob : new Blob([stored.buffer], { type: stored.type })
}
