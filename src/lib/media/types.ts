/**
 * Universal media model (cloud mode). One Firestore document per file in
 * users/{uid}/media/{id}; the file itself lives in Cloud Storage.
 *
 * Scores keep their historical `Score` type (lib/storage/types.ts): the
 * cloud adapter maps them to and from `MediaItem`, so the score pages and the
 * reader work unchanged in both modes.
 */
import type { FormatId } from '@/shared/formats'
import type { MediaKind } from '@/shared/kinds'
import type { ReadingState } from '@/lib/storage/types'

export type { MediaKind } from '@/shared/kinds'

export type MediaStatus = 'uploading' | 'ready' | 'failed' | 'purged'

export interface MediaFile {
  name: string
  type: string
  size: number
  format: FormatId
  /** Content fingerprint used to detect duplicates (see lib/media/fingerprint.ts). */
  fingerprint: string | null
  md5?: string | null
}

/** Playback / reading position, synchronised across devices. */
export interface MediaProgress {
  /** Seconds for audio and video, page index for PDF, percentage for EPUB. */
  position: number
  duration: number
  /** EPUB location (CFI). */
  location?: string | null
  completed?: boolean
  updatedAt: number
}

export interface AudioTrack {
  index: number
  language?: string
  codec?: string
  channels?: number
  title?: string
  isDefault?: boolean
}

export interface SubtitleTrack {
  id: string
  language?: string
  label?: string
  codec?: string
  /** Embedded in the container (not readable by browsers without conversion). */
  embedded?: boolean
  isDefault?: boolean
}

export interface Chapter {
  title: string
  /** Start, in seconds (audiobooks) or as a fraction 0–1 (books without timing). */
  start: number
}

export interface Bookmark {
  id: string
  label: string
  /** Seconds, page index or EPUB CFI. */
  position: number | string
  createdAt: number
}

export interface Conversion {
  status: 'pending' | 'running' | 'ready' | 'failed'
  mode: 'mp4' | 'hls'
  outputPath?: string
  minutes?: number
  estimatedCostUsd?: number
  error?: string | null
}

export interface MediaItem {
  id: string
  kind: MediaKind
  status: MediaStatus
  title: string
  /** Second line of a card: artist, author, director… */
  subtitle?: string | null
  description?: string | null
  year?: number | null
  genres?: string[]
  tags?: string[]
  file: MediaFile
  storagePath: string
  thumbnailPath: string | null
  collectionIds: string[]
  favoritedAt: number | null
  watchlistAt?: number | null
  lastOpenedAt: number | null
  createdAt: number
  updatedAt: number
  deletedAt: number | null
  progress?: MediaProgress | null

  duration?: number
  width?: number
  height?: number
  pageCount?: number
  aspectRatio?: number

  // Scores
  reading?: ReadingState | null
  autoScrollSpeed?: number | null
  // Music
  artist?: string | null
  album?: string | null
  albumArtist?: string | null
  trackNumber?: number | null
  discNumber?: number | null
  // Books and audiobooks
  author?: string | null
  narrator?: string | null
  chapters?: Chapter[]
  bookmarks?: Bookmark[]
  // Series
  seriesId?: string | null
  season?: number | null
  episode?: number | null
  // Photos
  takenAt?: number | null
  camera?: string | null
  // Video
  tracks?: { audio?: AudioTrack[]; subtitles?: SubtitleTrack[] }
  technical?: {
    container?: string
    videoCodec?: string
    audioCodec?: string
    bitrate?: number
    frameRate?: number
    hdr?: boolean
    playable?: 'direct' | 'needs-conversion' | 'unknown'
  }
  conversion?: Conversion | null
  preferences?: { audioTrack?: number; subtitleTrack?: string | null; playbackRate?: number } | null
}

/** Fields the browser may change (mirrors firestore.rules). */
export type MediaPatch = Partial<
  Pick<
    MediaItem,
    | 'title'
    | 'subtitle'
    | 'description'
    | 'year'
    | 'genres'
    | 'tags'
    | 'collectionIds'
    | 'favoritedAt'
    | 'watchlistAt'
    | 'lastOpenedAt'
    | 'progress'
    | 'reading'
    | 'autoScrollSpeed'
    | 'deletedAt'
    | 'artist'
    | 'album'
    | 'albumArtist'
    | 'trackNumber'
    | 'discNumber'
    | 'author'
    | 'narrator'
    | 'seriesId'
    | 'season'
    | 'episode'
    | 'bookmarks'
    | 'chapters'
    | 'preferences'
    | 'takenAt'
    | 'camera'
  >
>

export interface MediaCollection {
  id: string
  name: string
  kind?: MediaKind | null
  createdAt: number
  updatedAt: number
  deletedAt: number | null
}

export interface Playlist {
  id: string
  name: string
  description?: string | null
  itemIds: string[]
  createdAt: number
  updatedAt: number
  deletedAt: number | null
}

export interface Series {
  id: string
  title: string
  year?: number | null
  description?: string | null
  genres?: string[]
  posterPath?: string | null
  createdAt: number
  updatedAt: number
  deletedAt: number | null
}

export interface UserProfile {
  email: string
  displayName: string | null
  photoURL: string | null
  usage: { bytes: number; files: number }
  settings: Record<string, unknown>
}
