import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'

/**
 * PDF.js is loaded on demand (import and reader only) to keep the initial
 * bundle light. The “legacy” build is used on purpose: it ships polyfills
 * that make it work on Safari / iPadOS 18+ and Chromium 125+, whereas the
 * modern build only targets the latest Chrome and Firefox.
 */
type PdfjsModule = typeof import('pdfjs-dist/legacy/build/pdf.mjs')

let modulePromise: Promise<PdfjsModule> | null = null

export function loadPdfjs(): Promise<PdfjsModule> {
  modulePromise ??= Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ])
    .then(([pdfjs, worker]) => {
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default
      return pdfjs
    })
    .catch((error) => {
      modulePromise = null
      throw error
    })
  return modulePromise
}

const assets = `${import.meta.env.BASE_URL}pdfjs/`

export async function openPdfDocument(data: Uint8Array): Promise<PDFDocumentLoadingTask> {
  const pdfjs = await loadPdfjs()
  return pdfjs.getDocument({
    data,
    cMapUrl: `${assets}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${assets}standard_fonts/`,
    wasmUrl: `${assets}wasm/`,
    iccUrl: `${assets}iccs/`,
    verbosity: 0,
  })
}

export type PdfErrorKind = 'password' | 'invalid' | 'unknown'

export function classifyPdfError(error: unknown): PdfErrorKind {
  const name = error instanceof Error ? error.name : ''
  if (name === 'PasswordException') return 'password'
  if (name === 'InvalidPDFException' || name === 'FormatError' || name === 'UnknownErrorException') return 'invalid'
  return 'unknown'
}

export function isRenderingCancelled(error: unknown): boolean {
  return error instanceof Error && error.name === 'RenderingCancelledException'
}

export type { PDFDocumentProxy }
