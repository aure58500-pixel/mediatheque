/**
 * Reading files of the user's library.
 *
 * - Small and medium files (thumbnails, PDF, EPUB, photos, subtitles) are read
 *   through the Firebase Storage endpoint with the user's ID token: the
 *   Storage security rules check ownership on every request.
 * - Audio and video are streamed by the <audio>/<video> elements, which cannot
 *   send headers: they use short-lived signed URLs from the getMediaUrls
 *   function (HTTP Range requests go straight to Cloud Storage).
 * - Thumbnails are cached on the device (IndexedDB), so a library is not
 *   downloaded again at every visit.
 */
import { openDB, type IDBPDatabase } from 'idb'
import { api, type SignedUrl, type UrlPurpose } from './api'
import { storageEndpoint } from './config'
import { getFirebase } from './firebase'

export class FileAccessError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'FileAccessError'
    this.status = status
  }
}

async function idToken(): Promise<string> {
  const user = getFirebase().auth.currentUser
  if (!user) throw new FileAccessError(401, 'Connexion requise.')
  return user.getIdToken()
}

export function objectUrl(path: string): string {
  const { bucket } = getFirebase()
  return `${storageEndpoint()}/v0/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(path)}?alt=media`
}

/** Downloads a whole object with progress (bytes received / total). */
export async function fetchObject(
  path: string,
  { onProgress, signal }: { onProgress?: (loaded: number, total: number) => void; signal?: AbortSignal } = {},
): Promise<Blob> {
  const response = await fetch(objectUrl(path), { headers: { Authorization: `Firebase ${await idToken()}` }, signal })
  if (response.status === 404) throw new FileAccessError(404, 'Fichier introuvable dans votre bibliothèque.')
  if (response.status === 401 || response.status === 403) throw new FileAccessError(response.status, 'Accès refusé à ce fichier.')
  if (!response.ok) throw new FileAccessError(response.status, `Téléchargement impossible (${response.status}).`)
  const type = response.headers.get('Content-Type') ?? 'application/octet-stream'
  const total = Number(response.headers.get('Content-Length')) || 0
  if (!onProgress || !response.body) return new Blob([await response.arrayBuffer()], { type })

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let loaded = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    loaded += value.byteLength
    onProgress(loaded, total)
  }
  return new Blob(chunks as BlobPart[], { type })
}

// ── Thumbnail cache (IndexedDB) ───────────────────────────────────────────

interface ThumbCacheSchema {
  thumbs: { key: string; value: { blob: Blob; storedAt: number } }
}

let cacheDb: Promise<IDBPDatabase<ThumbCacheSchema>> | null = null
const cache = () => (cacheDb ??= openDB<ThumbCacheSchema>('portee-cloud-cache', 1, { upgrade: (db) => db.createObjectStore('thumbs') }))

const memory = new Map<string, Promise<Blob | null>>()
const MAX_PARALLEL = 6
let active = 0
const waiting: Array<() => void> = []

async function limited<T>(task: () => Promise<T>): Promise<T> {
  if (active >= MAX_PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve))
  active += 1
  try {
    return await task()
  } finally {
    active -= 1
    waiting.shift()?.()
  }
}

/**
 * Thumbnail of a media, from the device cache or Cloud Storage. `version`
 * (the media's update time) invalidates the cache when a poster changes.
 */
export function getThumbnail(path: string | null | undefined, version: number): Promise<Blob | null> {
  if (!path) return Promise.resolve(null)
  const key = `${path}#${version}`
  let pending = memory.get(key)
  if (!pending) {
    pending = (async () => {
      const db = await cache().catch(() => null)
      const cached = await db?.get('thumbs', key).catch(() => undefined)
      if (cached) return cached.blob
      try {
        const blob = await limited(() => fetchObject(path))
        await db?.put('thumbs', { blob, storedAt: Date.now() }, key).catch(() => undefined)
        return blob
      } catch (error) {
        if (error instanceof FileAccessError && error.status === 404) return null
        throw error
      }
    })()
    pending.catch(() => memory.delete(key))
    memory.set(key, pending)
  }
  return pending
}

/** Empties the device cache (Settings → storage, sign-out). */
export async function clearFileCache(): Promise<void> {
  memory.clear()
  const db = await cache().catch(() => null)
  await db?.clear('thumbs').catch(() => undefined)
}

// ── Signed URLs ───────────────────────────────────────────────────────────

const signed = new Map<string, SignedUrl & { url: string; expiresAt: number }>()
const SAFETY_MARGIN = 5 * 60 * 1000

const urlKey = (id: string, purpose: UrlPurpose, extra = '') => `${id}:${purpose}:${extra}`

/** Signed URL for playback or download, reused until shortly before it expires. */
export async function getSignedUrl(
  id: string,
  purpose: UrlPurpose,
  { trackId, variant, fresh }: { trackId?: string; variant?: 'original' | 'converted'; fresh?: boolean } = {},
): Promise<string> {
  const key = urlKey(id, purpose, `${trackId ?? ''}${variant ?? ''}`)
  const cached = signed.get(key)
  if (!fresh && cached && cached.expiresAt - SAFETY_MARGIN > Date.now()) return cached.url
  const { urls } = await api.getMediaUrls([{ id, purpose, trackId, variant }])
  const result = urls[0]
  if (!result?.url || !result.expiresAt) {
    throw new FileAccessError(404, result?.error === 'not-found' ? 'Fichier introuvable.' : 'Lecture momentanément impossible.')
  }
  signed.set(key, { ...result, url: result.url, expiresAt: result.expiresAt })
  return result.url
}

/** Signs several playback URLs at once (a music queue), in one request. */
export async function prefetchSignedUrls(ids: string[], purpose: UrlPurpose = 'stream'): Promise<void> {
  const missing = ids.filter((id) => {
    const cached = signed.get(urlKey(id, purpose))
    return !cached || cached.expiresAt - SAFETY_MARGIN <= Date.now()
  })
  for (let i = 0; i < missing.length; i += 50) {
    const { urls } = await api.getMediaUrls(missing.slice(i, i + 50).map((id) => ({ id, purpose })))
    for (const result of urls) {
      if (result.url && result.expiresAt) signed.set(urlKey(result.id, purpose), { ...result, url: result.url, expiresAt: result.expiresAt })
    }
  }
}

/** Starts a browser download of the original file (signed URL with attachment disposition). */
export async function downloadOriginal(id: string): Promise<void> {
  const url = await getSignedUrl(id, 'download', { fresh: true })
  const link = document.createElement('a')
  link.href = url
  link.rel = 'noopener'
  document.body.append(link)
  link.click()
  link.remove()
}
