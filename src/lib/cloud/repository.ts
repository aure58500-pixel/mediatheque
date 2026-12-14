/**
 * Client-side mirror of the user's library, synchronised with Firestore.
 *
 * Cost-aware synchronisation:
 *  1. documents already on the device are read from the Firestore offline
 *     cache (no billed read);
 *  2. only documents whose `syncedAt` (server time) is newer than the last
 *     sync are fetched, then a realtime listener keeps every open device in
 *     sync (another device's progress, a finished upload…);
 *  3. deletions arrive as small tombstones (status `purged`), removed after
 *     180 days by a TTL policy — a device unused for longer resyncs fully.
 *
 * Writes are optimistic: the interface updates at once, Firestore queues the
 * write while offline and the rules validate it on the server.
 */
import {
  collection,
  doc,
  getDocs,
  getDocsFromCache,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Firestore,
} from 'firebase/firestore'
import type { MediaCollection, MediaItem, MediaPatch, Playlist, Series, UserProfile } from '@/lib/media/types'
import { api } from './api'
import { getFirebase } from './firebase'

export interface RepositorySnapshot {
  status: 'loading' | 'ready'
  error: string | null
  /** Every non-purged media, including the ones in the trash. */
  media: readonly MediaItem[]
  byId: ReadonlyMap<string, MediaItem>
  collections: readonly MediaCollection[]
  playlists: readonly Playlist[]
  series: readonly Series[]
  profile: UserProfile | null
}

type CollectionName = 'media' | 'collections' | 'playlists' | 'series'

const FULL_RESYNC_AFTER = 150 * 86_400_000

const toMillis = (value: unknown): number | null => (value instanceof Timestamp ? value.toMillis() : null)

function withoutUndefined<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T
}

const str = (value: unknown): string | null => (typeof value === 'string' ? value : null)
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const arr = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])

export function normalizeMedia(id: string, data: DocumentData): MediaItem {
  const file = (data.file ?? {}) as Record<string, unknown>
  return {
    ...(data as Partial<MediaItem>),
    id,
    kind: data.kind,
    status: data.status ?? 'ready',
    title: str(data.title) ?? str(file.name) ?? 'Sans titre',
    file: {
      name: str(file.name) ?? '',
      type: str(file.type) ?? 'application/octet-stream',
      size: num(file.size) ?? 0,
      format: (file.format as MediaItem['file']['format']) ?? 'text',
      fingerprint: str(file.fingerprint),
      md5: str(file.md5),
    },
    storagePath: str(data.storagePath) ?? '',
    thumbnailPath: str(data.thumbnailPath),
    collectionIds: arr<string>(data.collectionIds),
    favoritedAt: num(data.favoritedAt),
    watchlistAt: num(data.watchlistAt),
    lastOpenedAt: num(data.lastOpenedAt),
    createdAt: num(data.createdAt) ?? 0,
    updatedAt: num(data.updatedAt) ?? 0,
    deletedAt: num(data.deletedAt),
    genres: arr<string>(data.genres),
    tags: arr<string>(data.tags),
  }
}

const normalizers: Record<CollectionName, (id: string, data: DocumentData) => unknown> = {
  media: normalizeMedia,
  collections: (id, data) => ({
    id,
    name: str(data.name) ?? 'Collection',
    kind: str(data.kind),
    createdAt: num(data.createdAt) ?? 0,
    updatedAt: num(data.updatedAt) ?? 0,
    deletedAt: num(data.deletedAt),
  }),
  playlists: (id, data) => ({
    id,
    name: str(data.name) ?? 'Playlist',
    description: str(data.description),
    itemIds: arr<string>(data.itemIds),
    createdAt: num(data.createdAt) ?? 0,
    updatedAt: num(data.updatedAt) ?? 0,
    deletedAt: num(data.deletedAt),
  }),
  series: (id, data) => ({
    id,
    title: str(data.title) ?? 'Série',
    year: num(data.year),
    description: str(data.description),
    genres: arr<string>(data.genres),
    posterPath: str(data.posterPath),
    createdAt: num(data.createdAt) ?? 0,
    updatedAt: num(data.updatedAt) ?? 0,
    deletedAt: num(data.deletedAt),
  }),
}

export class MediaRepository {
  readonly uid: string
  private readonly db: Firestore
  private readonly maps: Record<CollectionName, Map<string, unknown>> = {
    media: new Map(),
    collections: new Map(),
    playlists: new Map(),
    series: new Map(),
  }
  private profile: UserProfile | null = null
  private listeners = new Set<() => void>()
  private unsubscribers: Array<() => void> = []
  private snapshot: RepositorySnapshot
  private status: RepositorySnapshot['status'] = 'loading'
  private error: string | null = null
  private scheduled = false
  private started = false

  constructor(uid: string) {
    this.uid = uid
    this.db = getFirebase().db
    this.snapshot = this.buildSnapshot()
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = () => this.snapshot

  get(id: string): MediaItem | undefined {
    return this.maps.media.get(id) as MediaItem | undefined
  }

  private buildSnapshot(): RepositorySnapshot {
    const media = [...(this.maps.media.values() as Iterable<MediaItem>)]
    const live = <T extends { deletedAt: number | null }>(name: CollectionName) =>
      [...(this.maps[name].values() as Iterable<T>)].filter((entry) => entry.deletedAt === null)
    return {
      status: this.status,
      error: this.error,
      media,
      byId: new Map(media.map((item) => [item.id, item])),
      collections: live<MediaCollection>('collections'),
      playlists: live<Playlist>('playlists'),
      series: live<Series>('series'),
      profile: this.profile,
    }
  }

  /** Coalesces the many changes of one sync into a single render. */
  private emit() {
    if (this.scheduled) return
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      this.snapshot = this.buildSnapshot()
      for (const listener of this.listeners) listener()
    })
  }

  private col(name: CollectionName) {
    return collection(this.db, 'users', this.uid, name)
  }

  private cursorKey(name: CollectionName) {
    return `portee:sync:${this.uid}:${name}`
  }

  private apply(name: CollectionName, id: string, data: DocumentData) {
    if (name === 'media' && data.status === 'purged') this.maps.media.delete(id)
    else this.maps[name].set(id, normalizers[name](id, data))
  }

  async start(): Promise<void> {
    if (this.started) return
    this.started = true
    const names: CollectionName[] = ['media', 'collections', 'playlists', 'series']
    const hadCache = await Promise.all(names.map((name) => this.loadFromCache(name)))
    if (this.maps.media.size > 0) {
      // Something to show right away; the server delta follows.
      this.status = 'ready'
    }
    this.emit()
    await Promise.all(names.map((name, index) => this.syncFromServer(name, hadCache[index])))
    this.status = 'ready'
    this.emit()
    this.listenProfile()
  }

  stop() {
    for (const unsubscribe of this.unsubscribers) unsubscribe()
    this.unsubscribers = []
    this.listeners.clear()
  }

  private async loadFromCache(name: CollectionName): Promise<boolean> {
    try {
      const snapshot = await getDocsFromCache(this.col(name))
      for (const entry of snapshot.docs) this.apply(name, entry.id, entry.data())
      return snapshot.size > 0
    } catch {
      return false
    }
  }

  private async syncFromServer(name: CollectionName, hadCache: boolean): Promise<void> {
    let cursor = Number(localStorage.getItem(this.cursorKey(name))) || 0
    if (!hadCache || Date.now() - cursor > FULL_RESYNC_AFTER) cursor = 0
    try {
      if (cursor === 0) {
        // First visit on this device (or a long absence): one full read.
        const snapshot = await getDocs(this.col(name))
        for (const entry of snapshot.docs) {
          this.apply(name, entry.id, entry.data())
          cursor = Math.max(cursor, toMillis(entry.get('syncedAt')) ?? 0)
        }
        localStorage.setItem(this.cursorKey(name), String(cursor || Date.now() - 60_000))
      }
    } catch (error) {
      this.error = (error as Error).message
    }
    this.listen(name, cursor)
  }

  /** Realtime listener for documents changed after `cursor` (billed only for those). */
  private listen(name: CollectionName, cursor: number) {
    let latest = cursor
    const unsubscribe = onSnapshot(
      query(this.col(name), where('syncedAt', '>', Timestamp.fromMillis(cursor))),
      (snapshot) => {
        for (const change of snapshot.docChanges()) {
          // A document can leave the query while its server timestamp is pending: never a deletion.
          if (change.type === 'removed' || change.doc.metadata.hasPendingWrites) continue
          this.apply(name, change.doc.id, change.doc.data())
          latest = Math.max(latest, toMillis(change.doc.get('syncedAt')) ?? 0)
        }
        if (!snapshot.metadata.fromCache && latest > 0) localStorage.setItem(this.cursorKey(name), String(latest))
        this.error = null
        this.emit()
      },
      (error) => {
        this.error = error.message
        this.emit()
      },
    )
    this.unsubscribers.push(unsubscribe)
  }

  private listenProfile() {
    const unsubscribe = onSnapshot(
      doc(this.db, 'users', this.uid),
      (snapshot) => {
        const data = snapshot.data()
        if (!data) return
        this.profile = {
          email: str(data.email) ?? '',
          displayName: str(data.displayName),
          photoURL: str(data.photoURL),
          usage: { bytes: num(data.usage?.bytes) ?? 0, files: num(data.usage?.files) ?? 0 },
          settings: (data.settings as Record<string, unknown> | undefined) ?? {},
        }
        this.emit()
      },
      () => undefined,
    )
    this.unsubscribers.push(unsubscribe)
  }

  // ── Media ───────────────────────────────────────────────────────────────

  /** Local insert of a media created by the server (prepareUpload / completeUpload). */
  upsertLocal(item: MediaItem) {
    this.maps.media.set(item.id, item)
    this.emit()
  }

  async updateMedia(id: string, patch: MediaPatch): Promise<MediaItem> {
    const current = this.get(id)
    if (!current) throw new Error('Média introuvable.')
    const updatedAt = Date.now()
    const next: MediaItem = { ...current, ...patch, updatedAt }
    this.maps.media.set(id, next)
    this.emit()
    try {
      await updateDoc(doc(this.col('media'), id), {
        ...withoutUndefined(patch as Record<string, unknown>),
        updatedAt,
        syncedAt: serverTimestamp(),
      })
      return next
    } catch (error) {
      this.maps.media.set(id, current)
      this.emit()
      throw error
    }
  }

  private async batchUpdate(ids: string[], patch: (item: MediaItem) => MediaPatch) {
    const items = ids.map((id) => this.get(id)).filter((item): item is MediaItem => Boolean(item))
    const updatedAt = Date.now()
    for (let start = 0; start < items.length; start += 400) {
      const batch = writeBatch(this.db)
      for (const item of items.slice(start, start + 400)) {
        const changes = patch(item)
        this.maps.media.set(item.id, { ...item, ...changes, updatedAt })
        batch.update(doc(this.col('media'), item.id), { ...changes, updatedAt, syncedAt: serverTimestamp() })
      }
      this.emit()
      await batch.commit()
    }
  }

  /** Moves media to the trash (restorable for 30 days). */
  trash(ids: string[]) {
    const deletedAt = Date.now()
    return this.batchUpdate(ids, () => ({ deletedAt }))
  }

  restore(ids: string[]) {
    return this.batchUpdate(ids, () => ({ deletedAt: null }))
  }

  /** Permanent deletion of trashed media (files included), done by the server. */
  async purge(ids: string[]) {
    const result = await api.purgeMedia(ids)
    for (const id of ids) this.maps.media.delete(id)
    this.emit()
    return result
  }

  // ── Collections ─────────────────────────────────────────────────────────

  async createCollection(name: string, kind: MediaCollection['kind'] = null): Promise<MediaCollection> {
    const ref = doc(this.col('collections'))
    const now = Date.now()
    const value: MediaCollection = { id: ref.id, name, kind, createdAt: now, updatedAt: now, deletedAt: null }
    this.maps.collections.set(ref.id, value)
    this.emit()
    await setDoc(ref, withoutUndefined({ name, kind: kind ?? null, createdAt: now, updatedAt: now, deletedAt: null, syncedAt: serverTimestamp() }))
    return value
  }

  async renameCollection(id: string, name: string): Promise<MediaCollection> {
    const current = this.maps.collections.get(id) as MediaCollection | undefined
    if (!current) throw new Error('Collection introuvable.')
    const next = { ...current, name, updatedAt: Date.now() }
    this.maps.collections.set(id, next)
    this.emit()
    await updateDoc(doc(this.col('collections'), id), { name, updatedAt: next.updatedAt, syncedAt: serverTimestamp() })
    return next
  }

  async deleteCollection(id: string): Promise<void> {
    const current = this.maps.collections.get(id) as MediaCollection | undefined
    if (!current) return
    this.maps.collections.set(id, { ...current, deletedAt: Date.now() })
    const members = [...(this.maps.media.values() as Iterable<MediaItem>)].filter((item) => item.collectionIds.includes(id))
    await this.batchUpdate(
      members.map((item) => item.id),
      (item) => ({ collectionIds: item.collectionIds.filter((entry) => entry !== id) }),
    )
    await updateDoc(doc(this.col('collections'), id), { deletedAt: Date.now(), updatedAt: Date.now(), syncedAt: serverTimestamp() })
  }

  setCollectionMembership(collectionId: string, ids: string[], member: boolean) {
    return this.batchUpdate(
      ids.filter((id) => this.get(id)?.collectionIds.includes(collectionId) !== member),
      (item) => ({
        collectionIds: member ? [...item.collectionIds, collectionId] : item.collectionIds.filter((entry) => entry !== collectionId),
      }),
    )
  }

  // ── Playlists ───────────────────────────────────────────────────────────

  async savePlaylist(playlist: Omit<Playlist, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'> & { id?: string }): Promise<Playlist> {
    const ref = playlist.id ? doc(this.col('playlists'), playlist.id) : doc(this.col('playlists'))
    const existing = this.maps.playlists.get(ref.id) as Playlist | undefined
    const now = Date.now()
    const value: Playlist = {
      id: ref.id,
      name: playlist.name,
      description: playlist.description ?? null,
      itemIds: playlist.itemIds,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      deletedAt: null,
    }
    this.maps.playlists.set(ref.id, value)
    this.emit()
    await setDoc(ref, {
      name: value.name,
      description: value.description,
      itemIds: value.itemIds,
      createdAt: value.createdAt,
      updatedAt: now,
      deletedAt: null,
      syncedAt: serverTimestamp(),
    })
    return value
  }

  async deletePlaylist(id: string): Promise<void> {
    const current = this.maps.playlists.get(id) as Playlist | undefined
    if (!current) return
    this.maps.playlists.set(id, { ...current, deletedAt: Date.now() })
    this.emit()
    await updateDoc(doc(this.col('playlists'), id), { deletedAt: Date.now(), updatedAt: Date.now(), syncedAt: serverTimestamp() })
  }

  // ── Series ──────────────────────────────────────────────────────────────

  findSeriesByTitle(title: string): Series | undefined {
    const key = title.trim().toLocaleLowerCase('fr')
    return this.snapshot.series.find((entry) => entry.title.trim().toLocaleLowerCase('fr') === key)
  }

  async saveSeries(series: Omit<Series, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'> & { id?: string }): Promise<Series> {
    const ref = series.id ? doc(this.col('series'), series.id) : doc(this.col('series'))
    const existing = this.maps.series.get(ref.id) as Series | undefined
    const now = Date.now()
    const value: Series = {
      id: ref.id,
      title: series.title,
      year: series.year ?? null,
      description: series.description ?? null,
      genres: series.genres ?? [],
      posterPath: series.posterPath ?? existing?.posterPath ?? null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      deletedAt: null,
    }
    this.maps.series.set(ref.id, value)
    this.emit()
    await setDoc(ref, {
      title: value.title,
      year: value.year,
      description: value.description,
      genres: value.genres,
      posterPath: value.posterPath,
      createdAt: value.createdAt,
      updatedAt: value.updatedAt,
      deletedAt: null,
      syncedAt: serverTimestamp(),
    })
    return value
  }

  // ── Settings ────────────────────────────────────────────────────────────

  async saveSettings(settings: Record<string, unknown>): Promise<void> {
    if (this.profile) {
      this.profile = { ...this.profile, settings }
      this.emit()
    }
    await updateDoc(doc(this.db, 'users', this.uid), { settings, syncedAt: serverTimestamp() })
  }
}
