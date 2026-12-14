/**
 * Copies a local score library (this browser's IndexedDB, or a backup ZIP)
 * into the cloud library, without ever deleting the source:
 *  - collections are matched by name, or created;
 *  - scores already in the cloud (same SHA-256) are skipped, so the migration
 *    can be run again after an interruption;
 *  - every uploaded score is checked (size and fingerprint) before it counts
 *    as migrated; favourites, reading position and speed are carried over.
 */
import type { CloudScoreStorage } from '@/lib/cloud/CloudScoreStorage'
import type { MediaRepository } from '@/lib/cloud/repository'
import { openPorteeDatabase } from '@/lib/storage/indexeddb/database'
import { IndexedDbBlobStore } from '@/lib/storage/indexeddb/IndexedDbBlobStore'
import { IndexedDbLibraryStorage } from '@/lib/storage/indexeddb/IndexedDbLibraryStorage'
import type { Collection, LibraryStorage, Score } from '@/lib/storage/types'
import type { BackupContents } from '@/lib/backup/backup'

export interface MigrationItem {
  score: Score
  original: () => Promise<Blob>
  thumbnail: () => Promise<Blob | null>
}

export interface MigrationSource {
  label: string
  items: MigrationItem[]
  collections: Collection[]
}

export interface MigrationResult {
  migrated: number
  skipped: number
  failed: Array<{ title: string; reason: string }>
}

let localStorageInstance: LibraryStorage | null = null

/** The browser library of this origin (opened read-only in practice: nothing is written to it). */
export function localLibrary(): LibraryStorage {
  if (!localStorageInstance) {
    const db = openPorteeDatabase('portee')
    db.catch(() => undefined)
    localStorageInstance = new IndexedDbLibraryStorage(db, new IndexedDbBlobStore(db))
  }
  return localStorageInstance
}

export async function localSource(): Promise<MigrationSource> {
  const storage = localLibrary()
  const [scores, collections] = await Promise.all([storage.listScores(), storage.listCollections()])
  return {
    label: 'cet appareil',
    collections,
    items: scores.map((score) => ({ score, original: () => storage.getOriginalFile(score.id), thumbnail: () => storage.getThumbnail(score.id) })),
  }
}

export function backupSource(backup: BackupContents): MigrationSource {
  return {
    label: 'la sauvegarde',
    collections: backup.manifest.collections,
    items: backup.manifest.scores.map((entry) => ({
      score: { ...entry, file: { name: entry.file.name, type: entry.file.type, size: entry.file.size, hash: entry.file.hash ?? entry.file.sha256 } },
      original: async () => new Blob([backup.files[entry.file.path] as BlobPart], { type: entry.file.type }),
      thumbnail: async () => (entry.thumbnailPath && backup.files[entry.thumbnailPath] ? new Blob([backup.files[entry.thumbnailPath] as BlobPart], { type: 'image/webp' }) : null),
    })),
  }
}

export async function migrateToCloud(
  source: MigrationSource,
  repo: MediaRepository,
  cloud: CloudScoreStorage,
  onProgress: (done: number, total: number, title: string) => void,
): Promise<MigrationResult> {
  const result: MigrationResult = { migrated: 0, skipped: 0, failed: [] }

  // Collections: reuse those with the same name.
  const cloudCollections = await cloud.listCollections()
  const collectionIds = new Map<string, string>()
  for (const collection of source.collections) {
    const match = cloudCollections.find((entry) => entry.name.toLocaleLowerCase('fr') === collection.name.toLocaleLowerCase('fr'))
    collectionIds.set(collection.id, match?.id ?? (await cloud.createCollection(collection.name)).id)
  }

  let done = 0
  for (const item of source.items) {
    const { score } = item
    onProgress(done, source.items.length, score.title)
    try {
      if (score.file.hash && (await cloud.findScoresByHash(score.file.hash)).length > 0) {
        result.skipped += 1
      } else {
        const original = await item.original()
        if (original.size !== score.file.size) throw new Error('fichier local incomplet')
        const created = await cloud.createScore({
          title: score.title,
          artist: score.artist,
          kind: score.kind,
          pageCount: score.pageCount,
          aspectRatio: score.aspectRatio,
          file: score.file,
          collectionIds: score.collectionIds.map((id) => collectionIds.get(id)).filter((id): id is string => Boolean(id)),
          original,
          thumbnail: await item.thumbnail().catch(() => null),
        })
        // Verification: the server confirmed the size; the fingerprint must match too.
        const stored = repo.get(created.id)
        if (!stored || stored.file.size !== score.file.size || (score.file.hash && stored.file.fingerprint !== score.file.hash)) {
          throw new Error('vérification après envoi impossible')
        }
        await repo.updateMedia(created.id, {
          favoritedAt: score.favoritedAt,
          reading: score.reading,
          autoScrollSpeed: score.autoScrollSpeed,
          lastOpenedAt: score.lastOpenedAt,
        })
        result.migrated += 1
      }
    } catch (error) {
      result.failed.push({ title: score.title, reason: error instanceof Error ? error.message : 'erreur inconnue' })
    }
    done += 1
    onProgress(done, source.items.length, score.title)
  }
  return result
}
