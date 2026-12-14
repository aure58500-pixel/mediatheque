/**
 * Whitelist of descriptive metadata the client may attach when importing a
 * file (extracted from tags, EXIF, PDF/EPUB or video headers). Anything not
 * listed here is dropped; every value is type- and size-checked.
 */
import { stripControlCharacters } from './core.js'
import { LIMITS } from './shared/kinds.js'

type Sanitizer = (value: unknown) => unknown

const text =
  (max: number): Sanitizer =>
  (value) =>
    typeof value === 'string' ? stripControlCharacters(value).trim().slice(0, max) || null : null

const multiline =
  (max: number): Sanitizer =>
  (value) =>
    typeof value === 'string' ? stripControlCharacters(value, true).trim().slice(0, max) || null : null

const int =
  (min: number, max: number): Sanitizer =>
  (value) =>
    typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : null

const num =
  (min: number, max: number): Sanitizer =>
  (value) =>
    typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : null

const id = (value: unknown) => (typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value) ? value : null)

const list =
  (item: Sanitizer, max: number): Sanitizer =>
  (value) =>
    Array.isArray(value)
      ? [...new Set(value.slice(0, max).map(item).filter((entry) => entry !== null && entry !== undefined))]
      : []

const object =
  (shape: Record<string, Sanitizer>): Sanitizer =>
  (value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    const out: Record<string, unknown> = {}
    for (const [key, sanitize] of Object.entries(shape)) {
      const clean = sanitize((value as Record<string, unknown>)[key])
      if (clean !== null && clean !== undefined) out[key] = clean
    }
    return out
  }

const bool = (value: unknown) => (typeof value === 'boolean' ? value : null)

const objectList = (shape: Record<string, Sanitizer>, max: number): Sanitizer => {
  const item = object(shape)
  return (value) => (Array.isArray(value) ? value.slice(0, max).map(item).filter(Boolean) : [])
}

const FIELDS: Record<string, Sanitizer> = {
  subtitle: text(LIMITS.titleLength),
  description: multiline(LIMITS.descriptionLength),
  year: int(1800, 2200),
  genres: list(text(60), 20),
  tags: list(text(60), 50),
  collectionIds: list(id, 100),
  duration: num(0, 1_000_000),
  width: int(1, 100_000),
  height: int(1, 100_000),
  pageCount: int(1, 100_000),
  aspectRatio: num(0.02, 50),
  artist: text(LIMITS.titleLength),
  album: text(LIMITS.titleLength),
  albumArtist: text(LIMITS.titleLength),
  trackNumber: int(0, 10_000),
  discNumber: int(0, 1000),
  author: text(LIMITS.titleLength),
  narrator: text(LIMITS.titleLength),
  seriesId: id,
  season: int(0, 10_000),
  episode: int(0, 100_000),
  takenAt: num(0, 32_503_680_000_000),
  camera: text(120),
  chapters: objectList({ title: text(LIMITS.titleLength), start: num(0, 1_000_000) }, 2000),
  tracks: object({
    audio: objectList(
      {
        index: int(0, 1000),
        language: text(16),
        codec: text(32),
        channels: int(0, 64),
        title: text(120),
        isDefault: bool,
      },
      32,
    ),
    subtitles: objectList(
      {
        id: id,
        language: text(16),
        label: text(120),
        codec: text(32),
        embedded: bool,
        isDefault: bool,
      },
      64,
    ),
  }),
  technical: object({
    container: text(32),
    videoCodec: text(48),
    audioCodec: text(48),
    bitrate: num(0, 10_000_000_000),
    frameRate: num(0, 1000),
    hdr: bool,
    playable: (value) => (value === 'direct' || value === 'needs-conversion' || value === 'unknown' ? value : null),
  }),
}

/** Keeps only known, valid fields. Unknown keys are silently dropped. */
export function sanitizeMetadata(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {}
  const out: Record<string, unknown> = {}
  for (const [key, sanitize] of Object.entries(FIELDS)) {
    if (!(key in (input as Record<string, unknown>))) continue
    const value = sanitize((input as Record<string, unknown>)[key])
    if (value === null || value === undefined) continue
    if (Array.isArray(value) && value.length === 0) continue
    out[key] = value
  }
  return out
}
