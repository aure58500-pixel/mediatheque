/**
 * Content fingerprint used to detect duplicates before uploading anything.
 *
 * - Up to 128 MiB: SHA-256 of the whole file (same value as the historical
 *   score hash, so both detect each other).
 * - Larger files (videos, audiobooks): SHA-256 of the size and of three 4 MiB
 *   samples (start, middle, end), prefixed with `v1-`. Hashing 40 GB would take
 *   minutes in a browser; the samples are read in a fraction of a second and
 *   two different videos practically never share size and samples.
 */
const FULL_HASH_LIMIT = 128 * 1024 * 1024
const SAMPLE = 4 * 1024 * 1024

const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('')

export async function fingerprint(file: Blob): Promise<string | null> {
  // `crypto.subtle` only exists in secure contexts (HTTPS or localhost).
  if (!globalThis.crypto?.subtle) return null
  try {
    if (file.size <= FULL_HASH_LIMIT) return hex(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))
    const middle = Math.floor(file.size / 2)
    const parts = await Promise.all(
      [file.slice(0, SAMPLE), file.slice(middle - SAMPLE / 2, middle + SAMPLE / 2), file.slice(file.size - SAMPLE)].map((part) =>
        part.arrayBuffer(),
      ),
    )
    const header = new TextEncoder().encode(`portee-fingerprint-v1:${file.size}:`)
    const total = header.byteLength + parts.reduce((sum, part) => sum + part.byteLength, 0)
    const data = new Uint8Array(total)
    data.set(header, 0)
    let offset = header.byteLength
    for (const part of parts) {
      data.set(new Uint8Array(part), offset)
      offset += part.byteLength
    }
    return `v1-${hex(await crypto.subtle.digest('SHA-256', data))}`
  } catch {
    return null
  }
}
