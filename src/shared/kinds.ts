/**
 * Media categories and their storage layout, shared by the web application
 * and the Cloud Functions.
 *
 * Objects are stored per user:
 *   users/{uid}/{folder}/{mediaId}/original.{ext}   original file
 *   users/{uid}/{folder}/{mediaId}/converted/…      browser-compatible version (Transcoder API)
 *   users/{uid}/thumbnails/{mediaId}.webp           poster, cover or first page
 *   users/{uid}/subtitles/{mediaId}/{trackId}.vtt   WebVTT subtitles
 *   users/{uid}/metadata/…                          metadata exports (backups)
 */
// `.js` extension: these files are also compiled by the Cloud Functions build (Node ESM).
import { allMimesForFormat, type FormatId } from './formats.js'

export const MEDIA_KINDS = [
  'movie',
  'episode',
  'music',
  'ebook',
  'audiobook',
  'score',
  'photo',
  'video',
  'document',
] as const

export type MediaKind = (typeof MEDIA_KINDS)[number]

export const KIND_FOLDERS: Readonly<Record<MediaKind, string>> = {
  movie: 'movies',
  episode: 'series',
  music: 'music',
  ebook: 'books',
  audiobook: 'audiobooks',
  score: 'scores',
  photo: 'photos',
  video: 'videos',
  document: 'documents',
}

const VIDEO_FORMATS = ['mp4', 'mov', 'm4v', 'mkv', 'webm', 'avi', 'mpegts'] as const satisfies readonly FormatId[]
const AUDIO_FORMATS = ['mp3', 'm4a', 'm4b', 'flac', 'ogg', 'opus', 'wav', 'aac', 'aiff', 'mp4'] as const satisfies readonly FormatId[]
const IMAGE_FORMATS = ['jpeg', 'png', 'gif', 'webp', 'heic', 'avif', 'tiff', 'bmp'] as const satisfies readonly FormatId[]

/** Formats accepted for each category (checked before and after upload). */
export const KIND_FORMATS: Readonly<Record<MediaKind, readonly FormatId[]>> = {
  movie: VIDEO_FORMATS,
  episode: VIDEO_FORMATS,
  video: VIDEO_FORMATS,
  music: AUDIO_FORMATS,
  audiobook: AUDIO_FORMATS,
  ebook: ['pdf', 'epub'],
  score: ['pdf', 'png', 'jpeg', 'webp'],
  photo: IMAGE_FORMATS,
  document: [
    'pdf',
    'docx',
    'xlsx',
    'pptx',
    'odt',
    'ods',
    'odp',
    'msoffice',
    'rtf',
    'text',
    'zip',
    'epub',
    'jpeg',
    'png',
    'webp',
  ],
}

export const GiB = 1024 ** 3
export const MiB = 1024 ** 2

/** Hard limits, enforced by the Cloud Functions and the Storage security rules. */
export const LIMITS = {
  /** One file (a 4K movie remux rarely exceeds 80 GB). */
  maxFileBytes: 100 * GiB,
  thumbnailBytes: 1 * MiB,
  subtitleBytes: 2 * MiB,
  metadataBytes: 50 * MiB,
  titleLength: 300,
  descriptionLength: 5000,
  maxIdsPerRequest: 100,
} as const

export function isMediaKind(value: unknown): value is MediaKind {
  return typeof value === 'string' && (MEDIA_KINDS as readonly string[]).includes(value)
}

/** MIME types accepted for a category (canonical types produced by `mimeForFormat`). */
export function allowedMimes(kind: MediaKind): string[] {
  return [...new Set(KIND_FORMATS[kind].flatMap((format) => allMimesForFormat(format)))]
}

export function originalPath(uid: string, kind: MediaKind, mediaId: string, extension: string): string {
  return `users/${uid}/${KIND_FOLDERS[kind]}/${mediaId}/original.${extension}`
}

export function thumbnailPath(uid: string, ownerId: string): string {
  return `users/${uid}/thumbnails/${ownerId}.webp`
}

export function subtitlePath(uid: string, mediaId: string, trackId: string): string {
  return `users/${uid}/subtitles/${mediaId}/${trackId}.vtt`
}

export function convertedPrefix(uid: string, kind: MediaKind, mediaId: string): string {
  return `users/${uid}/${KIND_FOLDERS[kind]}/${mediaId}/converted/`
}
