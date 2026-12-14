/**
 * Portable backup of a local (browser) score library: a ZIP containing
 * `portee-backup.json` (metadata) and every original file and thumbnail.
 *
 * Used to move a library between origins (GitHub Pages → Firebase Hosting)
 * and as a restore procedure. Each file carries its SHA-256 so the import can
 * check that nothing was lost or altered.
 */
import { strFromU8, strToU8, unzip, zip, type Zippable } from 'fflate'
import type { Collection, LibraryStorage, Score } from '@/lib/storage/types'

export const BACKUP_VERSION = 1
const MANIFEST = 'portee-backup.json'

export interface BackupScore extends Omit<Score, 'file'> {
  file: Score['file'] & { path: string; sha256: string | null }
  thumbnailPath: string | null
}

export interface BackupManifest {
  app: 'portee'
  version: number
  createdAt: number
  scores: BackupScore[]
  collections: Collection[]
}

export interface BackupContents {
  manifest: BackupManifest
  files: Record<string, Uint8Array>
}

const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('')

export async function sha256(bytes: Uint8Array): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null
  return hex(await crypto.subtle.digest('SHA-256', bytes as BufferSource))
}

const extension = (score: Score) => (score.kind === 'pdf' ? 'pdf' : score.file.type === 'image/png' ? 'png' : 'jpg')

/** Builds the ZIP of the whole local library (files are stored, not recompressed). */
export async function exportLibrary(storage: LibraryStorage, onProgress?: (done: number, total: number) => void): Promise<Blob> {
  const [scores, collections] = await Promise.all([storage.listScores(), storage.listCollections()])
  const entries: Zippable = {}
  const manifestScores: BackupScore[] = []
  let done = 0
  for (const score of scores) {
    const original = new Uint8Array(await (await storage.getOriginalFile(score.id)).arrayBuffer())
    const path = `files/${score.id}/original.${extension(score)}`
    entries[path] = [original, { level: 0 }]
    const thumbnail = await storage.getThumbnail(score.id).catch(() => null)
    let thumbnailPath: string | null = null
    if (thumbnail) {
      thumbnailPath = `files/${score.id}/thumbnail.webp`
      entries[thumbnailPath] = [new Uint8Array(await thumbnail.arrayBuffer()), { level: 0 }]
    }
    manifestScores.push({ ...score, file: { ...score.file, path, sha256: await sha256(original) }, thumbnailPath })
    done += 1
    onProgress?.(done, scores.length)
  }
  const manifest: BackupManifest = { app: 'portee', version: BACKUP_VERSION, createdAt: Date.now(), scores: manifestScores, collections }
  entries[MANIFEST] = strToU8(JSON.stringify(manifest, null, 2))
  const data = await new Promise<Uint8Array>((resolve, reject) => zip(entries, (error, result) => (error ? reject(error) : resolve(result))))
  return new Blob([data as BlobPart], { type: 'application/zip' })
}

/** Reads and validates a backup ZIP. Throws a French message when it is not usable. */
export async function readBackup(file: File): Promise<BackupContents> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const files = await new Promise<Record<string, Uint8Array>>((resolve, reject) => unzip(bytes, (error, result) => (error ? reject(error) : resolve(result)))).catch(() => {
    throw new Error('Ce fichier n’est pas une sauvegarde Portée valide (ZIP illisible).')
  })
  const raw = files[MANIFEST]
  if (!raw) throw new Error('Sauvegarde incomplète : portee-backup.json est absent.')
  let manifest: BackupManifest
  try {
    manifest = JSON.parse(strFromU8(raw)) as BackupManifest
  } catch {
    throw new Error('Sauvegarde endommagée : métadonnées illisibles.')
  }
  if (manifest.app !== 'portee' || typeof manifest.version !== 'number' || !Array.isArray(manifest.scores)) {
    throw new Error('Ce fichier n’est pas une sauvegarde Portée.')
  }
  if (manifest.version > BACKUP_VERSION) throw new Error('Sauvegarde créée par une version plus récente de Portée.')
  for (const score of manifest.scores) {
    const original = files[score.file.path]
    if (!original) throw new Error(`Fichier manquant dans la sauvegarde : ${score.title}.`)
    if (score.file.sha256 && (await sha256(original)) !== score.file.sha256) throw new Error(`Fichier altéré dans la sauvegarde : ${score.title}.`)
  }
  return { manifest, files }
}

/** Restores a backup into a local library (scores already present by hash are skipped). */
export async function restoreLocally(storage: LibraryStorage, backup: BackupContents, onProgress?: (done: number, total: number) => void) {
  const existing = await storage.listCollections()
  const collectionIds = new Map<string, string>()
  for (const collection of backup.manifest.collections) {
    const match = existing.find((entry) => entry.name.toLowerCase() === collection.name.toLowerCase())
    collectionIds.set(collection.id, match?.id ?? (await storage.createCollection(collection.name)).id)
  }
  let restored = 0
  let skipped = 0
  let done = 0
  for (const score of backup.manifest.scores) {
    done += 1
    if (score.file.hash && (await storage.findScoresByHash(score.file.hash)).length > 0) {
      skipped += 1
      onProgress?.(done, backup.manifest.scores.length)
      continue
    }
    const thumbnail = score.thumbnailPath ? backup.files[score.thumbnailPath] : null
    const created = await storage.createScore({
      title: score.title,
      artist: score.artist,
      kind: score.kind,
      pageCount: score.pageCount,
      aspectRatio: score.aspectRatio,
      file: { name: score.file.name, type: score.file.type, size: score.file.size, hash: score.file.hash },
      collectionIds: score.collectionIds.map((id) => collectionIds.get(id)).filter((id): id is string => Boolean(id)),
      original: new Blob([backup.files[score.file.path] as BlobPart], { type: score.file.type }),
      thumbnail: thumbnail ? new Blob([thumbnail as BlobPart], { type: 'image/webp' }) : null,
    })
    await storage.updateScore(created.id, {
      favoritedAt: score.favoritedAt,
      reading: score.reading,
      autoScrollSpeed: score.autoScrollSpeed,
      lastOpenedAt: score.lastOpenedAt,
    })
    restored += 1
    onProgress?.(done, backup.manifest.scores.length)
  }
  return { restored, skipped }
}
