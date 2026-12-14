/**
 * Storage contracts.
 *
 * The interface components only talk to `LibraryStorage`. The current
 * implementation keeps everything in IndexedDB, but the same contract can be
 * backed by a REST/GraphQL API for metadata and an S3-compatible bucket for the
 * files (see `BlobStore`), without touching the UI.
 */

export type ScoreKind = 'pdf' | 'image'

export type FitMode = 'width' | 'page'

/** Where the reader was when the score was last closed. */
export interface ReadingState {
  /** Zero-based index of the page at the top of the viewport. */
  page: number
  /** Position inside that page, from 0 (top edge) to 1 (bottom edge). */
  offset: number
  /** Zoom factor relative to the fit mode (1 = fitted). */
  zoom: number
  fitMode: FitMode
  updatedAt: number
}

export interface ScoreFileInfo {
  name: string
  type: string
  size: number
  /** SHA-256 of the original file, used to detect duplicates. */
  hash: string | null
}

export interface Score {
  id: string
  title: string
  artist: string
  kind: ScoreKind
  pageCount: number
  /** Width / height ratio of the first page. */
  aspectRatio: number
  file: ScoreFileInfo
  collectionIds: string[]
  /** Timestamp of when the score was starred, `null` when it is not a favourite. */
  favoritedAt: number | null
  createdAt: number
  updatedAt: number
  lastOpenedAt: number | null
  reading: ReadingState | null
  /** Auto-scroll speed remembered for this score, `null` to use the default. */
  autoScrollSpeed: number | null
}

export interface Collection {
  id: string
  name: string
  createdAt: number
  updatedAt: number
}

export interface NewScoreInput {
  title: string
  artist: string
  kind: ScoreKind
  pageCount: number
  aspectRatio: number
  file: ScoreFileInfo
  collectionIds: string[]
  original: Blob
  thumbnail: Blob | null
}

export type ScorePatch = Partial<
  Pick<
    Score,
    | 'title'
    | 'artist'
    | 'collectionIds'
    | 'favoritedAt'
    | 'lastOpenedAt'
    | 'reading'
    | 'autoScrollSpeed'
  >
>

export interface LibraryStorage {
  listScores(): Promise<Score[]>
  getScore(id: string): Promise<Score | null>
  findScoresByHash(hash: string): Promise<Score[]>
  createScore(input: NewScoreInput): Promise<Score>
  updateScore(id: string, patch: ScorePatch): Promise<Score>
  /** Deletes the score, its original file and its thumbnail. */
  deleteScore(id: string): Promise<void>
  getOriginalFile(id: string): Promise<Blob>
  getThumbnail(id: string): Promise<Blob | null>

  listCollections(): Promise<Collection[]>
  createCollection(name: string): Promise<Collection>
  renameCollection(id: string, name: string): Promise<Collection>
  /** Deletes the collection and removes it from every score (scores are kept). */
  deleteCollection(id: string): Promise<void>
  /** Adds (`member = true`) or removes scores from a collection in one operation. */
  setCollectionMembership(collectionId: string, scoreIds: string[], member: boolean): Promise<void>

  /** Removes every score, file and collection. */
  clear(): Promise<void>
}

/**
 * Binary object storage, addressed by S3-like keys
 * (`scores/<id>/original`, `scores/<id>/thumbnail`).
 */
export interface BlobStore {
  put(key: string, blob: Blob): Promise<void>
  get(key: string): Promise<Blob | null>
  delete(keys: string[]): Promise<void>
  clear(): Promise<void>
}
