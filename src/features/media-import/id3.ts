/**
 * Text tags of the ID3v2 block (versions 2.2, 2.3 and 2.4) at the start of
 * MP3 files.
 *
 * MediaInfo reads these tags too, but it decodes ISO-8859-1 frames as UTF-8:
 * every accented letter becomes “�” (“Lumières” → “Lumi�res”). ISO-8859-1 is
 * the most common encoding of ID3v2.3 tags, so titles, artists and albums are
 * read here, with each frame's declared encoding.
 */
export interface Id3Tags {
  title?: string
  artist?: string
  albumArtist?: string
  album?: string
  composer?: string
  genre?: string
  track?: number
  disc?: number
  year?: number
}

type Field = keyof Id3Tags

const FRAMES: Readonly<Record<string, Field>> = {
  TIT2: 'title',
  TT2: 'title',
  TPE1: 'artist',
  TP1: 'artist',
  TPE2: 'albumArtist',
  TP2: 'albumArtist',
  TALB: 'album',
  TAL: 'album',
  TCOM: 'composer',
  TCM: 'composer',
  TCON: 'genre',
  TCO: 'genre',
  TRCK: 'track',
  TRK: 'track',
  TPOS: 'disc',
  TPA: 'disc',
  TYER: 'year',
  TYE: 'year',
  TDRC: 'year',
}

/** Largest tag read (cover art included). */
const MAX_TAG_BYTES = 32 * 1024 * 1024

const syncsafe = (bytes: Uint8Array, offset: number) =>
  ((bytes[offset] & 0x7f) << 21) | ((bytes[offset + 1] & 0x7f) << 14) | ((bytes[offset + 2] & 0x7f) << 7) | (bytes[offset + 3] & 0x7f)

const uint32 = (bytes: Uint8Array, offset: number) =>
  ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0

/** Removes the 0x00 inserted after each 0xFF by the “unsynchronisation” scheme. */
function resynchronise(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length)
  let length = 0
  for (let i = 0; i < bytes.length; i++) {
    out[length++] = bytes[i]
    if (bytes[i] === 0xff && bytes[i + 1] === 0x00) i += 1
  }
  return out.subarray(0, length)
}

/** Text frame: first byte = encoding (0 ISO-8859-1, 1 UTF-16 with BOM, 2 UTF-16BE, 3 UTF-8). */
export function decodeTextFrame(data: Uint8Array): string {
  const encoding = data[0]
  let body = data.subarray(1)
  let text: string
  if (encoding === 1 || encoding === 2) {
    let littleEndian = encoding === 1
    if (body[0] === 0xff && body[1] === 0xfe) {
      littleEndian = true
      body = body.subarray(2)
    } else if (body[0] === 0xfe && body[1] === 0xff) {
      littleEndian = false
      body = body.subarray(2)
    }
    text = new TextDecoder(littleEndian ? 'utf-16le' : 'utf-16be').decode(body)
  } else {
    // windows-1252 is the web's ISO-8859-1 (a superset of it).
    text = new TextDecoder(encoding === 3 ? 'utf-8' : 'windows-1252').decode(body)
  }
  // ID3v2.4 separates several values with NUL; trailing NULs are padding.
  return text
    .split('\u0000')
    .map((value) => value.trim())
    .filter(Boolean)
    .join(' / ')
}

function assign(tags: Id3Tags, field: Field, value: string) {
  if (field === 'track' || field === 'disc') {
    const number = Number.parseInt(value, 10)
    if (Number.isFinite(number) && number > 0) tags[field] = number
  } else if (field === 'year') {
    const year = Number(value.match(/\d{4}/)?.[0])
    if (year >= 1000) tags.year = year
  } else if (field === 'genre') {
    // “(17)” refers to the ID3v1 genre list; “(17)Rock” carries the name too.
    const name = value.replace(/^\(\d+\)\s*/, '').trim()
    if (name) tags.genre = name
  } else {
    tags[field] = value
  }
}

export function parseId3(bytes: Uint8Array): Id3Tags | null {
  if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return null
  const major = bytes[3]
  if (major < 2 || major > 4) return null
  const flags = bytes[5]
  const size = Math.min(syncsafe(bytes, 6), bytes.length - 10)
  let tag = bytes.subarray(10, 10 + size)
  if (flags & 0x80 && major < 4) tag = resynchronise(tag)

  let offset = 0
  if (flags & 0x40 && major >= 3) offset = major === 3 ? 4 + uint32(tag, 0) : syncsafe(tag, 0)
  const idLength = major === 2 ? 3 : 4
  const headerLength = major === 2 ? 6 : 10
  const tags: Id3Tags = {}

  while (offset + headerLength <= tag.length) {
    const id = String.fromCharCode(...tag.subarray(offset, offset + idLength))
    if (!/^[A-Z0-9]+$/.test(id)) break // padding
    const frameSize =
      major === 2 ? (tag[offset + 3] << 16) | (tag[offset + 4] << 8) | tag[offset + 5] : major === 4 ? syncsafe(tag, offset + 4) : uint32(tag, offset + 4)
    const frameFlags = major === 2 ? 0 : (tag[offset + 8] << 8) | tag[offset + 9]
    const start = offset + headerLength
    const end = start + frameSize
    if (frameSize <= 0 || end > tag.length) break

    const field = FRAMES[id]
    // Compressed or encrypted frames are left to MediaInfo.
    const unreadable = major === 3 ? frameFlags & 0x00c0 : major === 4 ? frameFlags & 0x000c : 0
    if (field && !unreadable) {
      let data = tag.subarray(start, end)
      if (major === 4 && frameFlags & 0x0001) data = data.subarray(4) // data length indicator
      if (major === 4 && frameFlags & 0x0002) data = resynchronise(data)
      const value = decodeTextFrame(data)
      if (value) assign(tags, field, value)
    }
    offset = end
  }
  return tags
}

/** Reads the ID3v2 tag at the start of a file (null when there is none). */
export async function readId3(file: Blob): Promise<Id3Tags | null> {
  const header = new Uint8Array(await file.slice(0, 10).arrayBuffer())
  if (header.length < 10 || header[0] !== 0x49 || header[1] !== 0x44 || header[2] !== 0x33) return null
  const size = syncsafe(header, 6)
  if (size <= 0 || size > MAX_TAG_BYTES) return null
  return parseId3(new Uint8Array(await file.slice(0, 10 + size).arrayBuffer()))
}
