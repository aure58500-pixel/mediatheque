import { formatBytes } from '@/lib/format'
import { classifyPdfError, openPdfDocument } from '@/lib/pdf/pdfjs'
import type { ScoreKind } from '@/lib/storage/types'
import { mergeWithPdfMetadata, suggestFromFileName, type TitleSuggestion } from './metadata'

export const ACCEPT_ATTRIBUTE = '.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg'
export const MAX_FILE_SIZE = 100 * 1024 * 1024
const THUMBNAIL_WIDTH = 520

type Mime = 'application/pdf' | 'image/png' | 'image/jpeg'

export type ImportErrorCode = 'unsupported' | 'empty' | 'too-large' | 'invalid' | 'password' | 'unreadable' | 'unknown'

const MESSAGES: Record<ImportErrorCode, string> = {
  unsupported: 'Format non pris en charge. Importez un PDF, un PNG ou un JPG.',
  empty: 'Ce fichier est vide.',
  'too-large': `Fichier trop volumineux : ${formatBytes(MAX_FILE_SIZE)} maximum.`,
  invalid: 'Ce fichier semble endommagé et ne peut pas être lu.',
  password: 'Ce PDF est protégé par un mot de passe et ne peut pas être ouvert.',
  unreadable: 'Impossible de lire ce fichier. A-t-il été déplacé ou supprimé ?',
  unknown: 'Une erreur inattendue est survenue pendant l’analyse du fichier.',
}

export class ImportFileError extends Error {
  readonly code: ImportErrorCode

  constructor(code: ImportErrorCode, options?: { cause?: unknown }) {
    super(MESSAGES[code], options)
    this.name = 'ImportFileError'
    this.code = code
  }
}

export interface FileAnalysis {
  kind: ScoreKind
  mime: Mime
  pageCount: number
  aspectRatio: number
  hash: string | null
  /** Exact bytes that were analysed, kept for storage. */
  original: Blob
  thumbnail: Blob
  suggestion: TitleSuggestion
}

export function describeImportError(error: unknown): string {
  if (error instanceof ImportFileError) return error.message
  return MESSAGES.unknown
}

/** Quick check used before reading the file, based on its name and declared type. */
export function isAcceptedFile(file: File): boolean {
  return mimeFromName(file) !== null
}

/**
 * Validates and analyses a file: real format (magic bytes), page count,
 * first-page thumbnail, SHA-256 fingerprint and title suggestion.
 * `onProgress` receives real progress values between 0 and 1.
 */
export async function analyzeFile(
  file: File,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<FileAnalysis> {
  const declared = mimeFromName(file)
  if (!declared) throw new ImportFileError('unsupported')
  if (file.size === 0) throw new ImportFileError('empty')
  if (file.size > MAX_FILE_SIZE) throw new ImportFileError('too-large')

  const bytes = await readWithProgress(file, (fraction) => onProgress(fraction * 0.6), signal)
  const mime = sniffMime(bytes)
  if (!mime) throw new ImportFileError(declared === 'application/pdf' ? 'invalid' : 'unsupported')

  const original = new Blob([bytes], { type: mime })
  const hash = await sha256(bytes)
  throwIfAborted(signal)
  onProgress(0.7)

  const fromName = suggestFromFileName(file.name)
  const result =
    mime === 'application/pdf' ? await analyzePdf(bytes, fromName, signal) : await analyzeImage(original, fromName)
  throwIfAborted(signal)
  onProgress(1)

  return { ...result, mime, hash, original }
}

// ── PDF ─────────────────────────────────────────────────────────────────────

async function analyzePdf(bytes: Uint8Array, fromName: TitleSuggestion, signal?: AbortSignal) {
  // PDF.js takes ownership of the buffer (it is transferred to its worker).
  const task = await openPdfDocument(bytes)
  const abort = () => void task.destroy()
  signal?.addEventListener('abort', abort, { once: true })
  try {
    const pdf = await task.promise
    if (pdf.numPages < 1) throw new ImportFileError('invalid')
    const page = await pdf.getPage(1)
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: THUMBNAIL_WIDTH / base.width })

    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    await page.render({ canvas, viewport }).promise
    const thumbnail = await canvasToImage(canvas)
    releaseCanvas(canvas)

    const metadata = await pdf.getMetadata().catch(() => null)
    const info = (metadata?.info ?? {}) as { Title?: unknown; Author?: unknown }

    return {
      kind: 'pdf' as const,
      pageCount: pdf.numPages,
      aspectRatio: base.width / base.height,
      thumbnail,
      suggestion: mergeWithPdfMetadata(fromName, { title: info.Title, author: info.Author }),
    }
  } catch (error) {
    if (error instanceof ImportFileError || signal?.aborted) throw error
    const kind = classifyPdfError(error)
    throw new ImportFileError(kind === 'password' ? 'password' : kind === 'invalid' ? 'invalid' : 'unknown', {
      cause: error,
    })
  } finally {
    signal?.removeEventListener('abort', abort)
    void task.destroy()
  }
}

// ── Images ──────────────────────────────────────────────────────────────────

async function analyzeImage(blob: Blob, fromName: TitleSuggestion) {
  const image = await decodeImage(blob)
  try {
    const width = image.width
    const height = image.height
    if (!width || !height) throw new ImportFileError('invalid')

    const targetWidth = Math.min(THUMBNAIL_WIDTH, width)
    const targetHeight = Math.round((height / width) * targetWidth)
    const canvas = document.createElement('canvas')
    canvas.width = targetWidth
    canvas.height = Math.min(targetHeight, targetWidth * 4)
    const context = canvas.getContext('2d')
    if (!context) throw new ImportFileError('unknown')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.imageSmoothingQuality = 'high'
    context.drawImage(image.source, 0, 0, targetWidth, targetHeight)
    const thumbnail = await canvasToImage(canvas)
    releaseCanvas(canvas)

    return { kind: 'image' as const, pageCount: 1, aspectRatio: width / height, thumbnail, suggestion: fromName }
  } finally {
    image.close()
  }
}

interface DecodedImage {
  source: CanvasImageSource
  width: number
  height: number
  close: () => void
}

/** Decodes an image honouring its EXIF orientation (photos taken with a phone). */
export async function decodeImage(blob: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' })
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() }
    } catch {
      // Fall back to an <img> element below.
    }
  }
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    await img.decode()
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) }
  } catch (error) {
    URL.revokeObjectURL(url)
    throw new ImportFileError('invalid', { cause: error })
  }
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function mimeFromName(file: File): Mime | null {
  const type = file.type.toLowerCase()
  if (type === 'application/pdf') return 'application/pdf'
  if (type === 'image/png') return 'image/png'
  if (type === 'image/jpeg' || type === 'image/jpg' || type === 'image/pjpeg') return 'image/jpeg'
  const extension = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1]
  if (extension === 'pdf') return 'application/pdf'
  if (extension === 'png') return 'image/png'
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg'
  return null
}

/** Identifies the real format from the first bytes, whatever the extension says. */
function sniffMime(bytes: Uint8Array): Mime | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png'
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  // The PDF header may be preceded by junk bytes (allowed within the first 1 KB).
  const head = bytes.subarray(0, Math.min(bytes.length, 1024))
  for (let i = 0; i + 4 < head.length; i++) {
    if (head[i] === 0x25 && head[i + 1] === 0x50 && head[i + 2] === 0x44 && head[i + 3] === 0x46 && head[i + 4] === 0x2d) {
      return 'application/pdf'
    }
  }
  return null
}

async function readWithProgress(
  file: File,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  try {
    if (typeof file.stream !== 'function') {
      const buffer = await file.arrayBuffer()
      onProgress(1)
      return new Uint8Array(buffer)
    }
    const reader = file.stream().getReader()
    let output = new Uint8Array(file.size)
    let offset = 0
    for (;;) {
      throwIfAborted(signal)
      const { done, value } = await reader.read()
      if (done) break
      if (offset + value.length > output.length) {
        const grown = new Uint8Array(Math.max(output.length * 2, offset + value.length))
        grown.set(output.subarray(0, offset))
        output = grown
      }
      output.set(value, offset)
      offset += value.length
      onProgress(Math.min(1, offset / file.size))
    }
    return offset === output.length ? output : output.slice(0, offset)
  } catch (error) {
    if (isAbortError(error)) throw error
    throw new ImportFileError('unreadable', { cause: error })
  }
}

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string | null> {
  // `crypto.subtle` only exists in secure contexts (HTTPS or localhost).
  if (!globalThis.crypto?.subtle) return null
  try {
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  } catch {
    return null
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

/** WebP where supported (smaller), JPEG otherwise (Safari cannot encode WebP). */
export async function canvasToImage(canvas: HTMLCanvasElement): Promise<Blob> {
  const webp = await canvasToBlob(canvas, 'image/webp', 0.86)
  if (webp && webp.type === 'image/webp') return webp
  const jpeg = await canvasToBlob(canvas, 'image/jpeg', 0.9)
  if (jpeg) return jpeg
  throw new ImportFileError('unknown')
}

export function releaseCanvas(canvas: HTMLCanvasElement) {
  // Frees the backing store immediately (important on iOS).
  canvas.width = 0
  canvas.height = 0
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Analyse annulée', 'AbortError')
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}
