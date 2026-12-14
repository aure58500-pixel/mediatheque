/**
 * Media lifecycle: prepare an upload, validate it once the bytes are in Cloud
 * Storage, hand out short-lived signed URLs, purge files from the trash.
 *
 * The browser uploads directly to Cloud Storage (Firebase resumable upload
 * protocol): file bytes never go through these functions.
 */
import { HttpsError, onCall } from 'firebase-functions/https'
import {
  FieldValue,
  Timestamp,
  asId,
  asIds,
  asInt,
  asRecord,
  asString,
  bucket,
  db,
  invalid,
  isEmulator,
  log,
  mediaRef,
  rateLimit,
  readLimits,
  requireAccess,
  userRef,
  warn,
} from './core.js'
import { sanitizeMetadata } from './metadata.js'
import { FORMATS, SNIFF_BYTES, allMimesForFormat, extensionForFormat, sniffFormat, type FormatId } from './shared/formats.js'
import {
  KIND_FORMATS,
  LIMITS,
  MiB,
  convertedPrefix,
  isMediaKind,
  originalPath,
  subtitlePath,
  thumbnailPath,
  type MediaKind,
} from './shared/kinds.js'

const TRASH_RETENTION_DAYS = 30
/** Purged documents stay as tombstones so other devices learn about the deletion. */
const TOMBSTONE_TTL_DAYS = 180

const URL_TTL = {
  stream: 6 * 60 * 60 * 1000,
  subtitle: 6 * 60 * 60 * 1000,
  download: 10 * 60 * 1000,
} as const

type UrlPurpose = keyof typeof URL_TTL

const callableOptions = { cors: true, enforceAppCheck: false } as const

// ── prepareUpload ─────────────────────────────────────────────────────────

/**
 * Validates an import request, checks the quota and duplicates, then creates
 * the media document (status `uploading`). Only then do the Storage rules
 * accept an upload to the returned path, with exactly the declared size and type.
 */
export const prepareUpload = onCall(callableOptions, async (request) => {
  const caller = requireAccess(request)
  rateLimit(caller.uid, 'prepareUpload', 240)
  const input = asRecord(request.data)

  if (!isMediaKind(input.kind)) invalid('Catégorie inconnue.')
  const kind: MediaKind = input.kind
  const fileName = asString(input.fileName, 'Nom du fichier', 255)
  const size = asInt(input.size, 'Taille', 1, LIMITS.maxFileBytes)
  const format = input.format as FormatId
  if (!KIND_FORMATS[kind].includes(format)) invalid(`Format non accepté pour cette catégorie.`)
  const mime = asString(input.mime, 'Type', 120)
  if (!allMimesForFormat(format).includes(mime)) invalid('Type MIME incohérent avec le format.')
  const fingerprint =
    input.fingerprint === null || input.fingerprint === undefined
      ? null
      : asString(input.fingerprint, 'Empreinte', 128)
  const title = asString(input.title ?? fileName, 'Titre', LIMITS.titleLength)
  const metadata = sanitizeMetadata(input.metadata)

  const [limits, profile] = await Promise.all([readLimits(), userRef(caller.uid).get()])
  const usedBytes = (profile.get('usage.bytes') as number | undefined) ?? 0
  if (usedBytes + size > limits.maxUserBytes) {
    throw new HttpsError('resource-exhausted', 'Espace de stockage autorisé dépassé.')
  }

  if (fingerprint && input.allowDuplicate !== true) {
    const duplicates = await userRef(caller.uid)
      .collection('media')
      .where('file.fingerprint', '==', fingerprint)
      .where('deletedAt', '==', null)
      .limit(1)
      .get()
    const existing = duplicates.docs.find((doc) => doc.get('status') === 'ready')
    if (existing) return { duplicateOf: existing.id, title: existing.get('title') as string }
  }

  const ref = userRef(caller.uid).collection('media').doc()
  const storagePath = originalPath(caller.uid, kind, ref.id, extensionForFormat(format, fileName))
  const now = Date.now()
  await ref.set({
    kind,
    title,
    status: 'uploading',
    file: { name: fileName, type: mime, size, format, fingerprint, md5: null },
    storagePath,
    thumbnailPath: null,
    collectionIds: [],
    favoritedAt: null,
    watchlistAt: null,
    lastOpenedAt: null,
    progress: null,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
    syncedAt: FieldValue.serverTimestamp(),
    ...metadata,
  })
  log('upload.prepared', caller.uid, { kind, format, size })
  return { mediaId: ref.id, storagePath, chunkSize: 8 * MiB }
})

// ── completeUpload ────────────────────────────────────────────────────────

async function readHead(path: string): Promise<Uint8Array> {
  const [buffer] = await bucket().file(path).download({ start: 0, end: SNIFF_BYTES - 1 })
  return new Uint8Array(buffer)
}

/** Same container family: the client and the server may refine audio MP4 differently. */
function compatibleFormats(declared: FormatId, detected: FormatId | null): boolean {
  if (!detected) return false
  if (declared === detected) return true
  const isoFamily: FormatId[] = ['mp4', 'mov', 'm4v', 'm4a', 'm4b']
  if (isoFamily.includes(declared) && isoFamily.includes(detected)) return true
  if ((declared === 'ogg' || declared === 'opus') && (detected === 'ogg' || detected === 'opus')) return true
  if ((declared === 'mkv' || declared === 'webm') && (detected === 'mkv' || detected === 'webm')) return true
  return false
}

/**
 * Called by the browser once the bytes are uploaded. Checks the stored object
 * (size and real format from its first bytes), attaches the thumbnail and the
 * subtitles uploaded next to it, then marks the media as ready.
 */
export const completeUpload = onCall(callableOptions, async (request) => {
  const caller = requireAccess(request)
  rateLimit(caller.uid, 'completeUpload', 240)
  const input = asRecord(request.data)
  const mediaId = asId(input.mediaId)
  const ref = mediaRef(caller.uid, mediaId)
  const snapshot = await ref.get()
  if (!snapshot.exists) throw new HttpsError('not-found', 'Import introuvable.')
  const media = snapshot.data()!
  if (media.status === 'ready') return { status: 'ready' }
  if (media.status !== 'uploading') throw new HttpsError('failed-precondition', 'Import déjà terminé ou annulé.')

  const original = bucket().file(media.storagePath as string)
  const [exists] = await original.exists()
  if (!exists) throw new HttpsError('failed-precondition', 'Le fichier n’est pas encore entièrement envoyé.')
  const [objectMetadata] = await original.getMetadata()
  if (Number(objectMetadata.size) !== media.file.size) {
    throw new HttpsError('failed-precondition', 'Taille du fichier envoyé incorrecte.')
  }

  const detected = sniffFormat(await readHead(media.storagePath as string), media.file.name as string)
  if (!compatibleFormats(media.file.format as FormatId, detected)) {
    await original.delete({ ignoreNotFound: true })
    await ref.update({ status: 'failed', error: 'invalid-format', updatedAt: Date.now(), syncedAt: FieldValue.serverTimestamp() })
    warn('upload.rejected', caller.uid, { declared: media.file.format, detected })
    throw new HttpsError('invalid-argument', 'Le contenu du fichier ne correspond pas à son format.')
  }

  // Optional companions uploaded by the browser before this call.
  const thumbnail = bucket().file(thumbnailPath(caller.uid, mediaId))
  let thumbnailRef: string | null = null
  const [thumbnailExists] = await thumbnail.exists()
  if (thumbnailExists) {
    const format = sniffFormat(await readHead(thumbnail.name))
    if (format && FORMATS[format].family === 'image') thumbnailRef = thumbnail.name
    else await thumbnail.delete({ ignoreNotFound: true })
  }

  const metadata = sanitizeMetadata(input.metadata)
  const tracks = (metadata.tracks ?? media.tracks ?? {}) as { subtitles?: Array<Record<string, unknown>> }
  if (tracks.subtitles?.length) {
    const checked = []
    for (const track of tracks.subtitles) {
      if (track.embedded === true || typeof track.id !== 'string') {
        checked.push(track)
        continue
      }
      const file = bucket().file(subtitlePath(caller.uid, mediaId, track.id))
      const [subtitleExists] = await file.exists()
      if (!subtitleExists) continue
      if (sniffFormat(await readHead(file.name)) === 'vtt') checked.push(track)
      else await file.delete({ ignoreNotFound: true })
    }
    metadata.tracks = { ...tracks, subtitles: checked }
  }

  await db.runTransaction(async (transaction) => {
    transaction.update(ref, {
      ...metadata,
      status: 'ready',
      'file.md5': objectMetadata.md5Hash ?? null,
      thumbnailPath: thumbnailRef,
      updatedAt: Date.now(),
      syncedAt: FieldValue.serverTimestamp(),
    })
    transaction.set(
      userRef(caller.uid),
      { usage: { bytes: FieldValue.increment(media.file.size as number), files: FieldValue.increment(1) } },
      { merge: true },
    )
  })
  log('upload.completed', caller.uid, { kind: media.kind, size: media.file.size })
  return { status: 'ready', thumbnailPath: thumbnailRef }
})

// ── abortUpload ───────────────────────────────────────────────────────────

/** Cancels an import that never completed and removes what was already stored. */
export const abortUpload = onCall(callableOptions, async (request) => {
  const caller = requireAccess(request)
  rateLimit(caller.uid, 'abortUpload', 240)
  const mediaId = asId(asRecord(request.data).mediaId)
  const ref = mediaRef(caller.uid, mediaId)
  const snapshot = await ref.get()
  if (!snapshot.exists) return { aborted: false }
  const media = snapshot.data()!
  if (media.status !== 'uploading' && media.status !== 'failed') {
    throw new HttpsError('failed-precondition', 'Ce média est déjà importé.')
  }
  await deleteObjects(caller.uid, mediaId, media.kind as MediaKind, media.storagePath as string)
  await ref.set(tombstone(media.kind as MediaKind))
  log('upload.aborted', caller.uid, { kind: media.kind })
  return { aborted: true }
})

// ── getMediaUrls ──────────────────────────────────────────────────────────

function contentDisposition(fileName: string): string {
  const fallback = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
}

async function signedUrl(path: string, purpose: UrlPurpose, fileName?: string): Promise<{ url: string; expiresAt: number }> {
  const expiresAt = Date.now() + URL_TTL[purpose]
  if (isEmulator) {
    // The Storage emulator neither signs nor checks signatures: the object is
    // served by its Cloud Storage API (with HTTP Range support), for local tests only.
    const host = process.env.FIREBASE_STORAGE_EMULATOR_HOST ?? '127.0.0.1:9199'
    const encoded = path.split('/').map(encodeURIComponent).join('/')
    return { url: `http://${host}/${bucket().name}/${encoded}?expires=${expiresAt}`, expiresAt }
  }
  const [url] = await bucket()
    .file(path)
    .getSignedUrl({
      version: 'v4',
      action: 'read',
      expires: expiresAt,
      ...(purpose === 'download' && fileName ? { responseDisposition: contentDisposition(fileName) } : {}),
    })
  return { url, expiresAt }
}

/**
 * Short-lived signed URLs for the <video>/<audio> elements (which cannot send
 * an Authorization header) and for downloads. Each URL targets one object of
 * the caller's own library; expired URLs are simply requested again.
 */
export const getMediaUrls = onCall(callableOptions, async (request) => {
  const caller = requireAccess(request)
  rateLimit(caller.uid, 'getMediaUrls', 600)
  const input = asRecord(request.data)
  if (!Array.isArray(input.requests) || input.requests.length === 0 || input.requests.length > LIMITS.maxIdsPerRequest) {
    invalid('Requêtes invalides.')
  }
  const requests = input.requests.map((entry) => {
    const item = asRecord(entry, 'élément')
    const purpose = item.purpose
    if (purpose !== 'stream' && purpose !== 'download' && purpose !== 'subtitle') invalid('Usage inconnu.')
    return {
      id: asId(item.id),
      purpose: purpose as UrlPurpose,
      // The callable SDK sends omitted optional fields as null.
      trackId: item.trackId === undefined || item.trackId === null ? null : asId(item.trackId, 'piste'),
      variant: item.variant === 'converted' ? ('converted' as const) : ('original' as const),
    }
  })

  const ids = [...new Set(requests.map((entry) => entry.id))]
  const docs = await db.getAll(...ids.map((id) => mediaRef(caller.uid, id)))
  const media = new Map(docs.filter((doc) => doc.exists).map((doc) => [doc.id, doc.data()!]))

  const urls = await Promise.all(
    requests.map(async (entry) => {
      const item = media.get(entry.id)
      if (!item || item.status !== 'ready') return { id: entry.id, purpose: entry.purpose, error: 'not-found' }
      try {
        if (entry.purpose === 'subtitle') {
          if (!entry.trackId) return { id: entry.id, purpose: entry.purpose, error: 'invalid' }
          const known = (item.tracks?.subtitles ?? []).some((track: { id?: string }) => track.id === entry.trackId)
          if (!known) return { id: entry.id, purpose: entry.purpose, error: 'not-found' }
          const signed = await signedUrl(subtitlePath(caller.uid, entry.id, entry.trackId), 'subtitle')
          return { id: entry.id, purpose: entry.purpose, trackId: entry.trackId, ...signed }
        }
        const converted = item.conversion?.status === 'ready' ? (item.conversion.outputPath as string | undefined) : undefined
        const path = entry.variant === 'converted' && converted ? converted : (item.storagePath as string)
        const signed = await signedUrl(path, entry.purpose, item.file?.name as string)
        return { id: entry.id, purpose: entry.purpose, variant: path === converted ? 'converted' : 'original', ...signed }
      } catch (error) {
        warn('url.failed', caller.uid, { purpose: entry.purpose, message: (error as Error).message })
        return { id: entry.id, purpose: entry.purpose, error: 'unavailable' }
      }
    }),
  )
  return { urls }
})

// ── Trash ─────────────────────────────────────────────────────────────────
// Moving to / restoring from the trash is a plain Firestore update (deletedAt),
// allowed by the security rules. Purging needs the server: it deletes files.

function tombstone(kind: MediaKind) {
  return {
    kind,
    status: 'purged',
    deletedAt: Date.now(),
    purgedAt: Date.now(),
    syncedAt: FieldValue.serverTimestamp(),
    // Firestore TTL policy on this field removes the tombstone later.
    expiresAt: Timestamp.fromMillis(Date.now() + TOMBSTONE_TTL_DAYS * 86_400_000),
  }
}

async function deleteObjects(uid: string, mediaId: string, kind: MediaKind, storagePath: string) {
  await Promise.all([
    bucket().file(storagePath).delete({ ignoreNotFound: true }),
    bucket().file(thumbnailPath(uid, mediaId)).delete({ ignoreNotFound: true }),
    bucket().deleteFiles({ prefix: `users/${uid}/subtitles/${mediaId}/` }),
    bucket().deleteFiles({ prefix: convertedPrefix(uid, kind, mediaId) }),
  ])
}

async function purge(uid: string, ids: string[], { onlyTrashed }: { onlyTrashed: boolean }) {
  let purged = 0
  let freed = 0
  for (const id of ids) {
    const ref = mediaRef(uid, id)
    const snapshot = await ref.get()
    if (!snapshot.exists) continue
    const media = snapshot.data()!
    if (media.status === 'purged') continue
    if (onlyTrashed && media.deletedAt === null) continue
    await deleteObjects(uid, id, media.kind as MediaKind, media.storagePath as string)
    const wasReady = media.status === 'ready'
    await db.runTransaction(async (transaction) => {
      transaction.set(ref, tombstone(media.kind as MediaKind))
      if (wasReady) {
        transaction.set(
          userRef(uid),
          { usage: { bytes: FieldValue.increment(-(media.file.size as number)), files: FieldValue.increment(-1) } },
          { merge: true },
        )
      }
    })
    purged += 1
    if (wasReady) freed += media.file.size as number
  }
  return { purged, freedBytes: freed }
}

/** Permanently deletes media that are in the trash (files and metadata). */
export const purgeMedia = onCall(callableOptions, async (request) => {
  const caller = requireAccess(request)
  rateLimit(caller.uid, 'purgeMedia', 60)
  const ids = asIds(asRecord(request.data).ids, LIMITS.maxIdsPerRequest)
  const result = await purge(caller.uid, ids, { onlyTrashed: true })
  log('trash.purged', caller.uid, result)
  return result
})

/** Empties trash entries older than the retention period (called by the app, at most daily). */
export const purgeExpiredTrash = onCall(callableOptions, async (request) => {
  const caller = requireAccess(request)
  rateLimit(caller.uid, 'purgeExpiredTrash', 10)
  const cutoff = Date.now() - TRASH_RETENTION_DAYS * 86_400_000
  const expired = await userRef(caller.uid).collection('media').where('deletedAt', '<', cutoff).limit(200).get()
  const ids = expired.docs.filter((doc) => doc.get('status') !== 'purged').map((doc) => doc.id)
  const result = ids.length ? await purge(caller.uid, ids, { onlyTrashed: true }) : { purged: 0, freedBytes: 0 }
  if (result.purged) log('trash.expired', caller.uid, result)
  return result
})

/** Removes imports abandoned for more than a week (their upload session has expired). */
export const cleanupStaleUploads = onCall(callableOptions, async (request) => {
  const caller = requireAccess(request)
  rateLimit(caller.uid, 'cleanupStaleUploads', 10)
  const cutoff = Date.now() - 7 * 86_400_000
  const stale = await userRef(caller.uid).collection('media').where('status', '==', 'uploading').limit(200).get()
  let removed = 0
  for (const doc of stale.docs) {
    if ((doc.get('createdAt') as number) > cutoff) continue
    await deleteObjects(caller.uid, doc.id, doc.get('kind') as MediaKind, doc.get('storagePath') as string)
    await doc.ref.set(tombstone(doc.get('kind') as MediaKind))
    removed += 1
  }
  return { removed }
})
