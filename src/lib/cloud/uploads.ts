/**
 * Upload queue of the cloud library.
 *
 * Each file goes through: prepare (server: validation, quota, duplicates) →
 * direct resumable upload to Cloud Storage → thumbnail and subtitles →
 * complete (server: checks the stored bytes). Two files are sent in parallel.
 *
 * Upload sessions are saved on the device: after a network loss, a closed
 * tab or a crash, importing the same file again resumes where Cloud Storage
 * stopped, instead of starting over.
 */
import { openDB, type IDBPDatabase } from 'idb'
import type { FormatId } from '@/shared/formats'
import { thumbnailPath, subtitlePath, type MediaKind } from '@/shared/kinds'
import { api, describeApiError } from './api'
import { storageEndpoint } from './config'
import { getFirebase } from './firebase'
import type { MediaRepository } from './repository'
import { cancelSession, resumableUpload, UploadError } from './resumableUpload'

export type UploadPhase = 'queued' | 'preparing' | 'uploading' | 'finalizing' | 'done' | 'duplicate' | 'paused' | 'error' | 'cancelled'

export interface SubtitleUpload {
  id: string
  language?: string
  label?: string
  vtt: Blob
}

export interface NewUpload {
  file: File
  kind: MediaKind
  format: FormatId
  mime: string
  title: string
  metadata: Record<string, unknown>
  thumbnail: Blob | null
  subtitles?: SubtitleUpload[]
  fingerprint: string | null
  allowDuplicate?: boolean
}

export interface UploadJob extends NewUpload {
  id: string
  phase: UploadPhase
  sent: number
  total: number
  /** Bytes per second, smoothed. */
  speed: number
  mediaId?: string
  duplicateOf?: { id: string; title: string }
  error?: string
  resumed: boolean
  addedAt: number
}

interface SavedSession {
  mediaId: string
  storagePath: string
  sessionUrl: string | null
  savedAt: number
}

interface SessionSchema {
  sessions: { key: string; value: SavedSession }
}

let sessionsDb: Promise<IDBPDatabase<SessionSchema>> | null = null
const sessions = () =>
  (sessionsDb ??= openDB<SessionSchema>('portee-uploads', 1, { upgrade: (db) => db.createObjectStore('sessions') }))

const SESSION_LIFETIME = 6 * 86_400_000

export class UploadService {
  private readonly repo: MediaRepository
  private jobs = new Map<string, UploadJob>()
  private controllers = new Map<string, AbortController>()
  private listeners = new Set<() => void>()
  private snapshot: readonly UploadJob[] = []
  private running = 0
  private emitTimer: number | null = null
  readonly concurrency = 2

  constructor(repo: MediaRepository) {
    this.repo = repo
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = () => this.snapshot

  private emit(immediate = false) {
    const flush = () => {
      this.emitTimer = null
      this.snapshot = [...this.jobs.values()]
      for (const listener of this.listeners) listener()
    }
    if (immediate) {
      if (this.emitTimer !== null) window.clearTimeout(this.emitTimer)
      flush()
    } else if (this.emitTimer === null) {
      // Progress events arrive dozens of times per second: ~8 renders per second are enough.
      this.emitTimer = window.setTimeout(flush, 120)
    }
  }

  private update(id: string, patch: Partial<UploadJob>, immediate = true) {
    const job = this.jobs.get(id)
    if (!job) return
    this.jobs.set(id, { ...job, ...patch })
    this.emit(immediate)
  }

  private sessionKey(job: NewUpload) {
    const identity = job.fingerprint ?? `${job.file.name}:${job.file.size}:${job.file.lastModified}`
    return `${this.repo.uid}:${job.kind}:${identity}`
  }

  /** Adds files to the queue and starts them as soon as a slot is free. */
  add(uploads: NewUpload[]): string[] {
    const ids = uploads.map((upload) => {
      const id = crypto.randomUUID()
      this.jobs.set(id, { ...upload, id, phase: 'queued', sent: 0, total: upload.file.size, speed: 0, resumed: false, addedAt: Date.now() })
      return id
    })
    this.emit(true)
    this.pump()
    return ids
  }

  pause(id: string) {
    const job = this.jobs.get(id)
    if (!job || !['queued', 'preparing', 'uploading'].includes(job.phase)) return
    this.controllers.get(id)?.abort()
    this.update(id, { phase: 'paused' })
  }

  resume(id: string) {
    const job = this.jobs.get(id)
    if (!job || !['paused', 'error'].includes(job.phase)) return
    this.update(id, { phase: 'queued', error: undefined })
    this.pump()
  }

  /** Imports a file the server reported as a duplicate anyway. */
  importAnyway(id: string) {
    const job = this.jobs.get(id)
    if (!job || job.phase !== 'duplicate') return
    this.update(id, { phase: 'queued', allowDuplicate: true, duplicateOf: undefined })
    this.pump()
  }

  async cancel(id: string) {
    const job = this.jobs.get(id)
    if (!job) return
    this.controllers.get(id)?.abort()
    this.update(id, { phase: 'cancelled' })
    const key = this.sessionKey(job)
    const db = await sessions().catch(() => null)
    const saved = await db?.get('sessions', key).catch(() => undefined)
    if (saved?.sessionUrl) await cancelSession(saved.sessionUrl, (force) => this.token(force))
    await db?.delete('sessions', key).catch(() => undefined)
    const mediaId = job.mediaId ?? saved?.mediaId
    if (mediaId && job.phase !== 'done') await api.abortUpload(mediaId).catch(() => undefined)
  }

  /** Removes finished, cancelled and duplicate entries from the list. */
  clearFinished() {
    for (const [id, job] of this.jobs) if (['done', 'cancelled', 'duplicate'].includes(job.phase)) this.jobs.delete(id)
    this.emit(true)
  }

  private token(force?: boolean): Promise<string> {
    const user = getFirebase().auth.currentUser
    if (!user) return Promise.reject(new UploadError('forbidden', 'Connexion requise.'))
    return user.getIdToken(force)
  }

  private pump() {
    while (this.running < this.concurrency) {
      const next = [...this.jobs.values()].find((job) => job.phase === 'queued')
      if (!next) return
      this.running += 1
      this.update(next.id, { phase: 'preparing' })
      void this.run(next.id).finally(() => {
        this.running -= 1
        this.controllers.delete(next.id)
        this.pump()
      })
    }
  }

  private async run(id: string) {
    const controller = new AbortController()
    this.controllers.set(id, controller)
    const job = this.jobs.get(id)!
    const key = this.sessionKey(job)
    const db = await sessions().catch(() => null)
    const { bucket } = getFirebase()

    try {
      // 1. Reuse an interrupted session for the same file, or prepare a new import.
      let saved = await db?.get('sessions', key).catch(() => undefined)
      const pending = saved ? this.repo.get(saved.mediaId) : undefined
      if (saved && (Date.now() - saved.savedAt > SESSION_LIFETIME || (pending && pending.status !== 'uploading'))) {
        await db?.delete('sessions', key).catch(() => undefined)
        saved = undefined
      }
      if (!saved) {
        const prepared = await api.prepareUpload({
          kind: job.kind,
          fileName: job.file.name,
          size: job.file.size,
          format: job.format,
          mime: job.mime,
          fingerprint: job.fingerprint,
          title: job.title,
          metadata: job.metadata,
          allowDuplicate: job.allowDuplicate,
        })
        if (prepared.duplicateOf !== undefined) {
          this.update(id, { phase: 'duplicate', duplicateOf: { id: prepared.duplicateOf, title: prepared.title } })
          return
        }
        saved = { mediaId: prepared.mediaId, storagePath: prepared.storagePath, sessionUrl: null, savedAt: Date.now() }
        await db?.put('sessions', saved, key).catch(() => undefined)
      }
      const session = saved
      this.update(id, { phase: 'uploading', mediaId: session.mediaId, resumed: Boolean(session.sessionUrl) })

      // 2. The file itself, straight to Cloud Storage.
      let lastTime = performance.now()
      let lastSent = 0
      let speed = 0
      await resumableUpload({
        endpoint: storageEndpoint(),
        bucket,
        path: session.storagePath,
        file: job.file,
        contentType: job.mime,
        getToken: (force) => this.token(force),
        sessionUrl: session.sessionUrl,
        signal: controller.signal,
        chunkSize: job.file.size > 2 * 1024 ** 3 ? 32 * 1024 * 1024 : 8 * 1024 * 1024,
        onSession: (sessionUrl) => {
          session.sessionUrl = sessionUrl
          void db?.put('sessions', { ...session, sessionUrl, savedAt: Date.now() }, key).catch(() => undefined)
        },
        onProgress: (sent, total) => {
          const now = performance.now()
          const elapsed = (now - lastTime) / 1000
          if (elapsed >= 0.5) {
            const instant = (sent - lastSent) / elapsed
            speed = speed ? speed * 0.7 + instant * 0.3 : instant
            lastTime = now
            lastSent = sent
          }
          this.update(id, { sent, total, speed }, false)
        },
      })

      // 3. Companion files, then the server-side check.
      this.update(id, { phase: 'finalizing', sent: job.file.size })
      const uid = this.repo.uid
      if (job.thumbnail) {
        await resumableUpload({
          endpoint: storageEndpoint(),
          bucket,
          path: thumbnailPath(uid, session.mediaId),
          file: job.thumbnail,
          contentType: job.thumbnail.type || 'image/webp',
          getToken: (force) => this.token(force),
          signal: controller.signal,
        }).catch(() => undefined)
      }
      for (const subtitle of job.subtitles ?? []) {
        await resumableUpload({
          endpoint: storageEndpoint(),
          bucket,
          path: subtitlePath(uid, session.mediaId, subtitle.id),
          file: subtitle.vtt,
          contentType: 'text/vtt',
          getToken: (force) => this.token(force),
          signal: controller.signal,
        })
      }
      await api.completeUpload(session.mediaId, job.metadata)
      await db?.delete('sessions', key).catch(() => undefined)
      this.update(id, { phase: 'done', sent: job.file.size })
    } catch (error) {
      const current = this.jobs.get(id)
      if (!current || current.phase === 'paused' || current.phase === 'cancelled') return
      if (error instanceof UploadError && error.code === 'aborted') return
      if (error instanceof UploadError && error.code === 'not-found') await db?.delete('sessions', key).catch(() => undefined)
      this.update(id, {
        phase: 'error',
        error:
          error instanceof UploadError
            ? error.code === 'forbidden'
              ? 'Envoi refusé : fichier différent de celui annoncé, ou accès retiré.'
              : error.message
            : describeApiError(error),
      })
    }
  }
}
