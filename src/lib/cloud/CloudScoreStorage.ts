/**
 * The historical storage contract of the score pages (`LibraryStorage`),
 * implemented on top of the cloud library: the score library, collections,
 * favourites, import dialog and reader work unchanged, now backed by
 * Firestore and Cloud Storage.
 *
 * `getScore`, `getOriginalFile`, `getThumbnail` and `updateScore` accept any
 * PDF or image media (books, documents): the PDF reader is shared.
 */
import { collator } from '@/lib/format'
import type { MediaItem, MediaPatch } from '@/lib/media/types'
import { StorageError } from '@/lib/storage/errors'
import type { Collection, LibraryStorage, NewScoreInput, Score, ScorePatch } from '@/lib/storage/types'
import { fetchObject, getThumbnail } from './files'
import type { MediaRepository } from './repository'
import type { UploadJob, UploadService } from './uploads'

const MAX_COLLECTION_NAME = 80

export function mediaToScore(item: MediaItem): Score {
  return {
    id: item.id,
    title: item.title,
    artist: item.artist ?? item.author ?? item.subtitle ?? '',
    kind: item.file.format === 'pdf' ? 'pdf' : 'image',
    pageCount: item.pageCount ?? 1,
    aspectRatio: item.aspectRatio ?? 0.707,
    file: { name: item.file.name, type: item.file.type, size: item.file.size, hash: item.file.fingerprint },
    collectionIds: item.collectionIds,
    favoritedAt: item.favoritedAt,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    lastOpenedAt: item.lastOpenedAt,
    reading: item.reading ?? null,
    autoScrollSpeed: item.autoScrollSpeed ?? null,
  }
}

export const isLiveScore = (item: MediaItem) => item.kind === 'score' && item.status === 'ready' && item.deletedAt === null

/** Keeps the last opened files in memory: reopening a score is instant. */
const recentFiles = new Map<string, Promise<Blob>>()

export class CloudScoreStorage implements LibraryStorage {
  private readonly repo: MediaRepository
  private readonly uploads: UploadService

  constructor(repo: MediaRepository, uploads: UploadService) {
    this.repo = repo
    this.uploads = uploads
  }

  private ready(): Promise<void> {
    if (this.repo.getSnapshot().status === 'ready') return Promise.resolve()
    return new Promise((resolve) => {
      const unsubscribe = this.repo.subscribe(() => {
        if (this.repo.getSnapshot().status === 'ready') {
          unsubscribe()
          resolve()
        }
      })
    })
  }

  private waitFor<T>(read: () => T | undefined, timeout: number): Promise<T | undefined> {
    const value = read()
    if (value !== undefined) return Promise.resolve(value)
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        unsubscribe()
        resolve(read())
      }, timeout)
      const unsubscribe = this.repo.subscribe(() => {
        const next = read()
        if (next === undefined) return
        window.clearTimeout(timer)
        unsubscribe()
        resolve(next)
      })
    })
  }

  private require(id: string): MediaItem {
    const item = this.repo.get(id)
    if (!item || item.status !== 'ready') throw new StorageError('not-found', 'Élément introuvable.')
    return item
  }

  // ── Scores ──────────────────────────────────────────────────────────────

  async listScores(): Promise<Score[]> {
    await this.ready()
    return this.repo.getSnapshot().media.filter(isLiveScore).map(mediaToScore)
  }

  async getScore(id: string): Promise<Score | null> {
    await this.ready()
    const item = this.repo.get(id)
    return item && item.status === 'ready' ? mediaToScore(item) : null
  }

  async findScoresByHash(hash: string): Promise<Score[]> {
    await this.ready()
    return this.repo
      .getSnapshot()
      .media.filter((item) => isLiveScore(item) && item.file.fingerprint === hash)
      .map(mediaToScore)
  }

  async createScore(input: NewScoreInput): Promise<Score> {
    const format = input.kind === 'pdf' ? 'pdf' : input.file.type === 'image/png' ? 'png' : 'jpeg'
    const file = new File([input.original], input.file.name, { type: input.file.type })
    const [jobId] = this.uploads.add([
      {
        file,
        kind: 'score',
        format,
        mime: input.file.type,
        title: input.title,
        metadata: {
          artist: input.artist || null,
          subtitle: input.artist || null,
          pageCount: input.pageCount,
          aspectRatio: input.aspectRatio,
          collectionIds: input.collectionIds,
        },
        thumbnail: input.thumbnail,
        fingerprint: input.file.hash,
        // The score import dialog already warns about duplicates.
        allowDuplicate: true,
      },
    ])
    const job = await new Promise<UploadJob>((resolve) => {
      const check = () => {
        const current = this.uploads.getSnapshot().find((entry) => entry.id === jobId)
        if (current && ['done', 'error', 'cancelled', 'duplicate'].includes(current.phase)) {
          unsubscribe()
          resolve(current)
        }
      }
      const unsubscribe = this.uploads.subscribe(check)
      check()
    })
    if (job.phase !== 'done' || !job.mediaId) {
      throw new StorageError('unknown', job.error ?? 'L’envoi de la partition a échoué.')
    }
    const mediaId = job.mediaId
    const item = await this.waitFor(() => {
      const current = this.repo.get(mediaId)
      return current?.status === 'ready' ? current : undefined
    }, 8000)
    if (item) return mediaToScore(item)
    // The realtime update is late: show the score right away, the listener will refine it.
    const now = Date.now()
    const local: MediaItem = {
      id: mediaId,
      kind: 'score',
      status: 'ready',
      title: input.title,
      artist: input.artist,
      file: { name: file.name, type: file.type, size: file.size, format, fingerprint: input.file.hash },
      storagePath: this.repo.get(mediaId)?.storagePath ?? '',
      thumbnailPath: null,
      collectionIds: input.collectionIds,
      favoritedAt: null,
      lastOpenedAt: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      pageCount: input.pageCount,
      aspectRatio: input.aspectRatio,
    }
    this.repo.upsertLocal(local)
    return mediaToScore(local)
  }

  async updateScore(id: string, patch: ScorePatch): Promise<Score> {
    this.require(id)
    const mediaPatch: MediaPatch = {}
    if (patch.title !== undefined) mediaPatch.title = patch.title.trim()
    if (patch.artist !== undefined) {
      mediaPatch.artist = patch.artist.trim() || null
      mediaPatch.subtitle = patch.artist.trim() || null
    }
    if (patch.collectionIds !== undefined) mediaPatch.collectionIds = [...new Set(patch.collectionIds)]
    if (patch.favoritedAt !== undefined) mediaPatch.favoritedAt = patch.favoritedAt
    if (patch.lastOpenedAt !== undefined) mediaPatch.lastOpenedAt = patch.lastOpenedAt
    if (patch.reading !== undefined) mediaPatch.reading = patch.reading
    if (patch.autoScrollSpeed !== undefined) mediaPatch.autoScrollSpeed = patch.autoScrollSpeed
    return mediaToScore(await this.repo.updateMedia(id, mediaPatch))
  }

  /** Moves the score to the trash (it can be restored for 30 days). */
  async deleteScore(id: string): Promise<void> {
    await this.repo.trash([id])
  }

  async getOriginalFile(id: string): Promise<Blob> {
    const item = this.require(id)
    let pending = recentFiles.get(id)
    if (!pending) {
      pending = fetchObject(item.storagePath)
      pending.catch(() => recentFiles.delete(id))
      recentFiles.set(id, pending)
      // Keep at most three files in memory.
      while (recentFiles.size > 3) recentFiles.delete(recentFiles.keys().next().value as string)
    }
    return pending
  }

  async getThumbnail(id: string): Promise<Blob | null> {
    const item = this.repo.get(id)
    return item ? getThumbnail(item.thumbnailPath, item.createdAt) : null
  }

  // ── Collections ─────────────────────────────────────────────────────────

  private toCollection = (collection: { id: string; name: string; createdAt: number; updatedAt: number }): Collection => ({
    id: collection.id,
    name: collection.name,
    createdAt: collection.createdAt,
    updatedAt: collection.updatedAt,
  })

  private validateName(name: string, exceptId?: string): string {
    const clean = name.replace(/\s+/g, ' ').trim()
    if (!clean) throw new StorageError('conflict', 'Le nom de la collection ne peut pas être vide.')
    if (clean.length > MAX_COLLECTION_NAME) {
      throw new StorageError('conflict', `Le nom ne doit pas dépasser ${MAX_COLLECTION_NAME} caractères.`)
    }
    const taken = this.repo
      .getSnapshot()
      .collections.some((collection) => collection.id !== exceptId && collator.compare(collection.name, clean) === 0)
    if (taken) throw new StorageError('conflict', 'Une collection porte déjà ce nom.')
    return clean
  }

  async listCollections(): Promise<Collection[]> {
    await this.ready()
    return [...this.repo.getSnapshot().collections].sort((a, b) => collator.compare(a.name, b.name)).map(this.toCollection)
  }

  async createCollection(name: string): Promise<Collection> {
    return this.toCollection(await this.repo.createCollection(this.validateName(name)))
  }

  async renameCollection(id: string, name: string): Promise<Collection> {
    return this.toCollection(await this.repo.renameCollection(id, this.validateName(name, id)))
  }

  async deleteCollection(id: string): Promise<void> {
    await this.repo.deleteCollection(id)
  }

  async setCollectionMembership(collectionId: string, scoreIds: string[], member: boolean): Promise<void> {
    await this.repo.setCollectionMembership(collectionId, scoreIds, member)
  }

  async clear(): Promise<void> {
    throw new StorageError('conflict', 'Les données en ligne se suppriment depuis la corbeille.')
  }
}
