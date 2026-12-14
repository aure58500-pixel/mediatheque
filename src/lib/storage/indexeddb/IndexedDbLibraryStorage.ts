import { createId } from '@/lib/id'
import { collator } from '@/lib/format'
import { StorageError, toStorageError } from '../errors'
import type {
  BlobStore,
  Collection,
  LibraryStorage,
  NewScoreInput,
  Score,
  ScorePatch,
} from '../types'
import type { PorteeDatabase } from './database'

const originalKey = (scoreId: string) => `scores/${scoreId}/original`
const thumbnailKey = (scoreId: string) => `scores/${scoreId}/thumbnail`

const MAX_COLLECTION_NAME = 80

/**
 * Metadata lives in IndexedDB object stores; binary files go through a
 * `BlobStore`, which can be swapped for an S3-compatible implementation.
 */
export class IndexedDbLibraryStorage implements LibraryStorage {
  private readonly db: Promise<PorteeDatabase>
  private readonly blobs: BlobStore

  constructor(db: Promise<PorteeDatabase>, blobs: BlobStore) {
    this.db = db
    this.blobs = blobs
  }

  // ── Scores ──────────────────────────────────────────────────────────────

  async listScores(): Promise<Score[]> {
    return this.run(async (db) => db.getAll('scores'))
  }

  async getScore(id: string): Promise<Score | null> {
    return this.run(async (db) => (await db.get('scores', id)) ?? null)
  }

  async findScoresByHash(hash: string): Promise<Score[]> {
    return this.run(async (db) => db.getAllFromIndex('scores', 'by-hash', hash))
  }

  async createScore(input: NewScoreInput): Promise<Score> {
    const now = Date.now()
    const id = createId()
    const score: Score = {
      id,
      title: input.title.trim(),
      artist: input.artist.trim(),
      kind: input.kind,
      pageCount: input.pageCount,
      aspectRatio: input.aspectRatio,
      file: input.file,
      collectionIds: unique(input.collectionIds),
      favoritedAt: null,
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: null,
      reading: null,
      autoScrollSpeed: null,
    }

    // Files first, metadata last: a score never references a missing file.
    const keys = [originalKey(id)]
    try {
      await this.blobs.put(originalKey(id), input.original)
      if (input.thumbnail) {
        keys.push(thumbnailKey(id))
        await this.blobs.put(thumbnailKey(id), input.thumbnail)
      }
      await this.run(async (db) => {
        await db.add('scores', score)
      })
      return score
    } catch (error) {
      await this.blobs.delete(keys).catch(() => undefined)
      throw toStorageError(error)
    }
  }

  async updateScore(id: string, patch: ScorePatch): Promise<Score> {
    return this.run(async (db) => {
      const tx = db.transaction('scores', 'readwrite')
      const current = await tx.store.get(id)
      if (!current) throw new StorageError('not-found', 'Partition introuvable.')
      const next: Score = { ...current, ...normalizePatch(patch) }
      // Reading position updates are not content edits.
      if (isContentEdit(patch)) next.updatedAt = Date.now()
      await tx.store.put(next)
      await tx.done
      return next
    })
  }

  async deleteScore(id: string): Promise<void> {
    await this.run(async (db) => db.delete('scores', id))
    await this.blobs.delete([originalKey(id), thumbnailKey(id)])
  }

  async getOriginalFile(id: string): Promise<Blob> {
    const blob = await this.blobs.get(originalKey(id))
    if (!blob) throw new StorageError('not-found', 'Le fichier de cette partition est introuvable.')
    return blob
  }

  async getThumbnail(id: string): Promise<Blob | null> {
    return this.blobs.get(thumbnailKey(id))
  }

  // ── Collections ─────────────────────────────────────────────────────────

  async listCollections(): Promise<Collection[]> {
    const collections = await this.run(async (db) => db.getAll('collections'))
    return collections.sort((a, b) => collator.compare(a.name, b.name))
  }

  async createCollection(name: string): Promise<Collection> {
    const cleanName = validateCollectionName(name)
    return this.run(async (db) => {
      const tx = db.transaction('collections', 'readwrite')
      const existing = await tx.store.getAll()
      assertUniqueName(existing, cleanName)
      const now = Date.now()
      const collection: Collection = { id: createId(), name: cleanName, createdAt: now, updatedAt: now }
      await tx.store.add(collection)
      await tx.done
      return collection
    })
  }

  async renameCollection(id: string, name: string): Promise<Collection> {
    const cleanName = validateCollectionName(name)
    return this.run(async (db) => {
      const tx = db.transaction('collections', 'readwrite')
      const all = await tx.store.getAll()
      const current = all.find((collection) => collection.id === id)
      if (!current) throw new StorageError('not-found', 'Collection introuvable.')
      assertUniqueName(
        all.filter((collection) => collection.id !== id),
        cleanName,
      )
      const next: Collection = { ...current, name: cleanName, updatedAt: Date.now() }
      await tx.store.put(next)
      await tx.done
      return next
    })
  }

  async deleteCollection(id: string): Promise<void> {
    await this.run(async (db) => {
      const tx = db.transaction(['collections', 'scores'], 'readwrite')
      const scores = tx.objectStore('scores')
      const members = await scores.index('by-collection').getAll(id)
      await Promise.all([
        tx.objectStore('collections').delete(id),
        ...members.map((score) =>
          scores.put({ ...score, collectionIds: score.collectionIds.filter((cid) => cid !== id) }),
        ),
      ])
      await tx.done
    })
  }

  async setCollectionMembership(collectionId: string, scoreIds: string[], member: boolean): Promise<void> {
    if (scoreIds.length === 0) return
    await this.run(async (db) => {
      const tx = db.transaction(['collections', 'scores'], 'readwrite')
      const collection = await tx.objectStore('collections').get(collectionId)
      if (!collection) throw new StorageError('not-found', 'Collection introuvable.')
      const scores = tx.objectStore('scores')
      for (const scoreId of scoreIds) {
        const score = await scores.get(scoreId)
        if (!score) continue
        const has = score.collectionIds.includes(collectionId)
        if (has === member) continue
        const collectionIds = member
          ? [...score.collectionIds, collectionId]
          : score.collectionIds.filter((cid) => cid !== collectionId)
        await scores.put({ ...score, collectionIds, updatedAt: Date.now() })
      }
      await tx.done
    })
  }

  async clear(): Promise<void> {
    await this.run(async (db) => {
      const tx = db.transaction(['scores', 'collections'], 'readwrite')
      await Promise.all([tx.objectStore('scores').clear(), tx.objectStore('collections').clear(), tx.done])
    })
    await this.blobs.clear()
  }

  // ── Helpers ─────────────────────────────────────────────────────────────

  private async run<T>(operation: (db: PorteeDatabase) => Promise<T>): Promise<T> {
    let db: PorteeDatabase
    try {
      db = await this.db
    } catch (error) {
      throw new StorageError('unavailable', 'Le stockage local de ce navigateur est indisponible.', {
        cause: error,
      })
    }
    try {
      return await operation(db)
    } catch (error) {
      throw toStorageError(error)
    }
  }
}

function unique(values: string[]): string[] {
  return [...new Set(values)]
}

function normalizePatch(patch: ScorePatch): ScorePatch {
  const next: ScorePatch = { ...patch }
  if (next.title !== undefined) next.title = next.title.trim()
  if (next.artist !== undefined) next.artist = next.artist.trim()
  if (next.collectionIds !== undefined) next.collectionIds = unique(next.collectionIds)
  return next
}

function isContentEdit(patch: ScorePatch): boolean {
  return (
    patch.title !== undefined ||
    patch.artist !== undefined ||
    patch.collectionIds !== undefined ||
    patch.favoritedAt !== undefined
  )
}

function validateCollectionName(name: string): string {
  const clean = name.replace(/\s+/g, ' ').trim()
  if (!clean) throw new StorageError('conflict', 'Le nom de la collection ne peut pas être vide.')
  if (clean.length > MAX_COLLECTION_NAME) {
    throw new StorageError('conflict', `Le nom ne doit pas dépasser ${MAX_COLLECTION_NAME} caractères.`)
  }
  return clean
}

function assertUniqueName(collections: Collection[], name: string): void {
  if (collections.some((collection) => collator.compare(collection.name, name) === 0)) {
    throw new StorageError('conflict', 'Une collection porte déjà ce nom.')
  }
}
