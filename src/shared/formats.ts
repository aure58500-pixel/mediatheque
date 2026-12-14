/**
 * File format detection from the first bytes of a file ("magic numbers").
 *
 * Shared by the web application (validation before upload) and the Cloud
 * Functions (validation after upload): the extension and the MIME type sent by
 * the browser are never trusted on their own.
 *
 * Pure TypeScript, no DOM or Node.js API: it only reads a Uint8Array.
 */

export type FormatFamily = 'document' | 'image' | 'video' | 'audio' | 'ebook' | 'subtitle' | 'archive'

export type FormatId =
  | 'pdf'
  | 'epub'
  | 'png'
  | 'jpeg'
  | 'gif'
  | 'webp'
  | 'heic'
  | 'avif'
  | 'tiff'
  | 'bmp'
  | 'mp4'
  | 'mov'
  | 'm4v'
  | 'mkv'
  | 'webm'
  | 'avi'
  | 'mpegts'
  | 'mp3'
  | 'm4a'
  | 'm4b'
  | 'flac'
  | 'ogg'
  | 'opus'
  | 'wav'
  | 'aac'
  | 'aiff'
  | 'zip'
  | 'docx'
  | 'xlsx'
  | 'pptx'
  | 'odt'
  | 'ods'
  | 'odp'
  | 'msoffice'
  | 'rtf'
  | 'text'
  | 'srt'
  | 'vtt'

export interface FormatInfo {
  id: FormatId
  /** Canonical MIME type stored with the object (never the browser's guess). */
  mime: string
  /** Extension used for the stored object name. */
  extension: string
  family: FormatFamily
  label: string
}

const info = (id: FormatId, mime: string, extension: string, family: FormatFamily, label: string): FormatInfo => ({
  id,
  mime,
  extension,
  family,
  label,
})

export const FORMATS: Readonly<Record<FormatId, FormatInfo>> = {
  pdf: info('pdf', 'application/pdf', 'pdf', 'document', 'PDF'),
  epub: info('epub', 'application/epub+zip', 'epub', 'ebook', 'EPUB'),
  png: info('png', 'image/png', 'png', 'image', 'PNG'),
  jpeg: info('jpeg', 'image/jpeg', 'jpg', 'image', 'JPEG'),
  gif: info('gif', 'image/gif', 'gif', 'image', 'GIF'),
  webp: info('webp', 'image/webp', 'webp', 'image', 'WebP'),
  heic: info('heic', 'image/heic', 'heic', 'image', 'HEIC'),
  avif: info('avif', 'image/avif', 'avif', 'image', 'AVIF'),
  tiff: info('tiff', 'image/tiff', 'tiff', 'image', 'TIFF'),
  bmp: info('bmp', 'image/bmp', 'bmp', 'image', 'BMP'),
  mp4: info('mp4', 'video/mp4', 'mp4', 'video', 'MP4'),
  mov: info('mov', 'video/quicktime', 'mov', 'video', 'MOV'),
  m4v: info('m4v', 'video/x-m4v', 'm4v', 'video', 'M4V'),
  mkv: info('mkv', 'video/x-matroska', 'mkv', 'video', 'MKV'),
  webm: info('webm', 'video/webm', 'webm', 'video', 'WebM'),
  avi: info('avi', 'video/x-msvideo', 'avi', 'video', 'AVI'),
  mpegts: info('mpegts', 'video/mp2t', 'ts', 'video', 'MPEG-TS'),
  mp3: info('mp3', 'audio/mpeg', 'mp3', 'audio', 'MP3'),
  m4a: info('m4a', 'audio/mp4', 'm4a', 'audio', 'M4A'),
  m4b: info('m4b', 'audio/mp4', 'm4b', 'audio', 'M4B'),
  flac: info('flac', 'audio/flac', 'flac', 'audio', 'FLAC'),
  ogg: info('ogg', 'audio/ogg', 'ogg', 'audio', 'Ogg Vorbis'),
  opus: info('opus', 'audio/ogg', 'opus', 'audio', 'Opus'),
  wav: info('wav', 'audio/wav', 'wav', 'audio', 'WAV'),
  aac: info('aac', 'audio/aac', 'aac', 'audio', 'AAC'),
  aiff: info('aiff', 'audio/aiff', 'aiff', 'audio', 'AIFF'),
  zip: info('zip', 'application/zip', 'zip', 'archive', 'ZIP'),
  docx: info('docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx', 'document', 'Word'),
  xlsx: info('xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', 'document', 'Excel'),
  pptx: info('pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'pptx', 'document', 'PowerPoint'),
  odt: info('odt', 'application/vnd.oasis.opendocument.text', 'odt', 'document', 'OpenDocument Texte'),
  ods: info('ods', 'application/vnd.oasis.opendocument.spreadsheet', 'ods', 'document', 'OpenDocument Classeur'),
  odp: info('odp', 'application/vnd.oasis.opendocument.presentation', 'odp', 'document', 'OpenDocument Présentation'),
  msoffice: info('msoffice', 'application/x-ole-storage', 'doc', 'document', 'Office 97-2003'),
  rtf: info('rtf', 'application/rtf', 'rtf', 'document', 'RTF'),
  text: info('text', 'text/plain', 'txt', 'document', 'Texte'),
  srt: info('srt', 'application/x-subrip', 'srt', 'subtitle', 'SRT'),
  vtt: info('vtt', 'text/vtt', 'vtt', 'subtitle', 'WebVTT'),
}

/** Number of leading bytes needed by `sniffFormat`. */
export const SNIFF_BYTES = 64 * 1024

const ascii = (bytes: Uint8Array, start: number, length: number): string => {
  let out = ''
  const end = Math.min(bytes.length, start + length)
  for (let i = start; i < end; i++) out += String.fromCharCode(bytes[i])
  return out
}

const startsWith = (bytes: Uint8Array, signature: readonly number[], offset = 0): boolean =>
  bytes.length >= offset + signature.length && signature.every((value, i) => bytes[offset + i] === value)

function indexOfAscii(bytes: Uint8Array, needle: string, from = 0, to = bytes.length): number {
  const first = needle.charCodeAt(0)
  const last = Math.min(to, bytes.length) - needle.length
  outer: for (let i = from; i <= last; i++) {
    if (bytes[i] !== first) continue
    for (let j = 1; j < needle.length; j++) if (bytes[i + j] !== needle.charCodeAt(j)) continue outer
    return i
  }
  return -1
}

const extensionOf = (fileName: string | undefined): string =>
  fileName && fileName.includes('.') ? fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase() : ''

const EXTENSION_ALIASES: Readonly<Record<string, FormatId>> = {
  jpe: 'jpeg',
  jpeg: 'jpeg',
  tif: 'tiff',
  heif: 'heic',
  ts: 'mpegts',
  md: 'text',
  markdown: 'text',
  csv: 'text',
  doc: 'msoffice',
  xls: 'msoffice',
  ppt: 'msoffice',
}

/**
 * Format announced by the file name alone. Only used to warn about a
 * misleading extension: validation always relies on `sniffFormat`.
 */
export function formatFromExtension(fileName: string | undefined): FormatId | null {
  const extension = extensionOf(fileName)
  if (!extension) return null
  return EXTENSION_ALIASES[extension] ?? Object.values(FORMATS).find((entry) => entry.extension === extension)?.id ?? null
}

/** ISO base media file format (MP4, MOV, M4A, HEIC, AVIF…): decided by the `ftyp` brands. */
function sniffIsoBmff(bytes: Uint8Array, extension: string): FormatId | null {
  if (ascii(bytes, 4, 4) !== 'ftyp') return null
  const boxSize = Math.min(bytes.length, (bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3])
  const major = ascii(bytes, 8, 4)
  const brands = new Set([major])
  for (let offset = 16; offset + 4 <= boxSize && offset < 256; offset += 4) brands.add(ascii(bytes, offset, 4))

  if (['avif', 'avis'].includes(major)) return 'avif'
  if (['heic', 'heix', 'hevc', 'heim', 'heis', 'hevm', 'hevs'].includes(major)) return 'heic'
  if ((major === 'mif1' || major === 'msf1') && (brands.has('heic') || brands.has('heix'))) return 'heic'
  if ((major === 'mif1' || major === 'msf1') && brands.has('avif')) return 'avif'
  if (major === 'M4B ') return 'm4b'
  if (major === 'M4A ' || major === 'M4P ') return extension === 'm4b' ? 'm4b' : 'm4a'
  if (major === 'qt  ') return 'mov'
  if (major.startsWith('M4V')) return 'm4v'
  // Generic MP4 brands (isom, mp41, mp42, avc1, dash, 3gp…): the extension only
  // refines the audio-only variants, the container is the same.
  if (extension === 'm4a') return 'm4a'
  if (extension === 'm4b') return 'm4b'
  if (extension === 'mov') return 'mov'
  return 'mp4'
}

function sniffZip(bytes: Uint8Array, extension: string): FormatId {
  // The OCF / ODF specifications put an uncompressed `mimetype` file first.
  const mimetype = ascii(bytes, 30, 8) === 'mimetype' ? ascii(bytes, 38, 80) : ''
  if (mimetype.startsWith('application/epub+zip')) return 'epub'
  if (mimetype.startsWith('application/vnd.oasis.opendocument.text')) return 'odt'
  if (mimetype.startsWith('application/vnd.oasis.opendocument.spreadsheet')) return 'ods'
  if (mimetype.startsWith('application/vnd.oasis.opendocument.presentation')) return 'odp'
  const limit = Math.min(bytes.length, SNIFF_BYTES)
  if (indexOfAscii(bytes, '[Content_Types].xml', 0, limit) !== -1 || ['docx', 'xlsx', 'pptx'].includes(extension)) {
    if (indexOfAscii(bytes, 'word/', 0, limit) !== -1) return 'docx'
    if (indexOfAscii(bytes, 'xl/', 0, limit) !== -1) return 'xlsx'
    if (indexOfAscii(bytes, 'ppt/', 0, limit) !== -1) return 'pptx'
    if (extension === 'docx' || extension === 'xlsx' || extension === 'pptx') return extension
  }
  if (extension === 'epub' && indexOfAscii(bytes, 'META-INF/container.xml', 0, limit) !== -1) return 'epub'
  return 'zip'
}

/** True when the sample looks like text (UTF-8 or Latin-1, no control characters). */
function looksLikeText(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false
  const sample = bytes.subarray(0, Math.min(bytes.length, 8192))
  let suspicious = 0
  for (let i = 0; i < sample.length; i++) {
    const byte = sample[i]
    if (byte === 0) return false
    if (byte < 9 || (byte > 13 && byte < 32 && byte !== 27)) suspicious++
  }
  return suspicious / sample.length < 0.01
}

function sniffText(bytes: Uint8Array, extension: string): FormatId | null {
  if (!looksLikeText(bytes)) return null
  // Skip a UTF-8 byte order mark.
  const offset = startsWith(bytes, [0xef, 0xbb, 0xbf]) ? 3 : 0
  const head = ascii(bytes, offset, 512)
  if (head.startsWith('WEBVTT')) return 'vtt'
  if (head.startsWith('{\\rtf')) return 'rtf'
  if (/^\s*\d+\s*\r?\n\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}\s*-->/.test(head) || extension === 'srt') {
    return /-->/.test(head) ? 'srt' : 'text'
  }
  return 'text'
}

/**
 * Detects the real format of a file from its first bytes (`SNIFF_BYTES` are
 * enough). The file name only disambiguates containers shared by several
 * formats (MP4 audio, legacy Office files). Returns `null` for unknown data.
 */
export function sniffFormat(bytes: Uint8Array, fileName?: string): FormatId | null {
  const extension = extensionOf(fileName)

  if (indexOfAscii(bytes, '%PDF-', 0, 1024) !== -1) return 'pdf'
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png'
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpeg'
  if (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a') return 'gif'
  if (startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a])) return 'tiff'

  if (ascii(bytes, 0, 4) === 'RIFF') {
    const type = ascii(bytes, 8, 4)
    if (type === 'WEBP') return 'webp'
    if (type === 'WAVE') return 'wav'
    if (type === 'AVI ') return 'avi'
    return null
  }
  if (ascii(bytes, 0, 4) === 'FORM' && ['AIFF', 'AIFC'].includes(ascii(bytes, 8, 4))) return 'aiff'

  const iso = sniffIsoBmff(bytes, extension)
  if (iso) return iso

  if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) {
    // EBML header: the DocType tells WebM from generic Matroska.
    return indexOfAscii(bytes, 'webm', 0, 64) !== -1 ? 'webm' : 'mkv'
  }
  if (bytes.length >= 377 && bytes[0] === 0x47 && bytes[188] === 0x47 && bytes[376] === 0x47) return 'mpegts'

  if (ascii(bytes, 0, 4) === 'fLaC') return 'flac'
  if (ascii(bytes, 0, 4) === 'OggS') return indexOfAscii(bytes, 'OpusHead', 0, 512) !== -1 ? 'opus' : 'ogg'
  if (ascii(bytes, 0, 3) === 'ID3') {
    // ID3 tags precede MP3 frames (and, rarely, AAC frames).
    return extension === 'aac' ? 'aac' : 'mp3'
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) {
    const layer = (bytes[1] >> 1) & 0x03
    if (layer === 0 && (bytes[1] & 0xf6) === 0xf0) return 'aac'
    if (layer !== 0) return 'mp3'
  }

  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return sniffZip(bytes, extension)
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return 'msoffice'
  if (ascii(bytes, 0, 2) === 'BM' && bytes.length > 26) return 'bmp'

  return sniffText(bytes, extension)
}

/** MIME type to store for a detected format (legacy Office files keep a precise type). */
export function mimeForFormat(format: FormatId, fileName?: string): string {
  if (format === 'msoffice') {
    const extension = extensionOf(fileName)
    if (extension === 'xls') return 'application/vnd.ms-excel'
    if (extension === 'ppt') return 'application/vnd.ms-powerpoint'
    return 'application/msword'
  }
  if (format === 'text') {
    const extension = extensionOf(fileName)
    if (extension === 'md' || extension === 'markdown') return 'text/markdown'
    if (extension === 'csv') return 'text/csv'
  }
  return FORMATS[format].mime
}

/** Extension to store for a detected format. */
export function extensionForFormat(format: FormatId, fileName?: string): string {
  const extension = extensionOf(fileName)
  if (format === 'msoffice' && ['doc', 'xls', 'ppt'].includes(extension)) return extension
  if (format === 'text' && ['md', 'markdown', 'csv', 'txt', 'log'].includes(extension)) return extension
  if (format === 'jpeg' && extension === 'jpeg') return 'jpeg'
  if (format === 'tiff' && extension === 'tif') return 'tif'
  return FORMATS[format].extension
}

/** Every MIME type that `mimeForFormat` can return, for server-side checks. */
export function allMimesForFormat(format: FormatId): string[] {
  if (format === 'msoffice') return ['application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint']
  if (format === 'text') return ['text/plain', 'text/markdown', 'text/csv']
  return [FORMATS[format].mime]
}
