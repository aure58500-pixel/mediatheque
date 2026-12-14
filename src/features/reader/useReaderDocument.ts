import { useEffect, useState } from 'react'
import { decodeImage } from '@/features/import/fileAnalysis'
import { classifyPdfError, openPdfDocument, type PDFDocumentProxy } from '@/lib/pdf/pdfjs'
import { useStorage } from '@/lib/storage/context'
import { StorageError } from '@/lib/storage/errors'
import type { Score } from '@/lib/storage/types'
import type { PageSize } from './layout'

export type ReaderDocument =
  | { kind: 'pdf'; pdf: PDFDocumentProxy; pages: PageSize[] }
  | { kind: 'image'; url: string; pages: PageSize[] }

export type ReaderDocumentState =
  | { status: 'loading' }
  | { status: 'error'; title: string; message: string }
  | { status: 'ready'; document: ReaderDocument }

/** Loads the original file from storage and prepares it for display. */
export function useReaderDocument(score: Pick<Score, 'id' | 'kind'>): ReaderDocumentState {
  const storage = useStorage()
  const [state, setState] = useState<ReaderDocumentState>({ status: 'loading' })

  // The reader is keyed by score id, so this effect runs once per opened score.
  useEffect(() => {
    let cancelled = false
    let dispose: (() => void) | undefined

    const load = async () => {
      const blob = await storage.getOriginalFile(score.id)
      if (cancelled) return

      if (score.kind === 'image') {
        const image = await decodeImage(blob)
        const size = { width: image.width, height: image.height }
        image.close()
        const url = URL.createObjectURL(blob)
        dispose = () => URL.revokeObjectURL(url)
        if (cancelled) return dispose()
        setState({ status: 'ready', document: { kind: 'image', url, pages: [size] } })
        return
      }

      const task = await openPdfDocument(new Uint8Array(await blob.arrayBuffer()))
      dispose = () => void task.destroy()
      if (cancelled) return dispose()
      const pdf = await task.promise
      const pages = await Promise.all(
        Array.from({ length: pdf.numPages }, async (_, index) => {
          const page = await pdf.getPage(index + 1)
          const viewport = page.getViewport({ scale: 1 })
          return { width: viewport.width, height: viewport.height }
        }),
      )
      if (cancelled) return
      setState({ status: 'ready', document: { kind: 'pdf', pdf, pages } })
    }

    load().catch((error: unknown) => {
      if (cancelled) return
      setState({ status: 'error', ...describeLoadError(error) })
    })

    return () => {
      cancelled = true
      dispose?.()
    }
  }, [storage, score.id, score.kind])

  return state
}

function describeLoadError(error: unknown): { title: string; message: string } {
  if (error instanceof StorageError && error.code === 'not-found') {
    return {
      title: 'Fichier introuvable',
      message: 'Le fichier de cette partition n’est plus disponible sur cet appareil. Vous pouvez la supprimer puis l’importer à nouveau.',
    }
  }
  if (error instanceof StorageError) {
    return { title: 'Lecture impossible', message: error.message }
  }
  const kind = classifyPdfError(error)
  if (kind === 'password') {
    return { title: 'PDF protégé', message: 'Ce PDF est protégé par un mot de passe et ne peut pas être affiché.' }
  }
  if (kind === 'invalid') {
    return { title: 'Fichier endommagé', message: 'Ce fichier ne peut pas être lu. Il est peut-être endommagé.' }
  }
  return {
    title: 'Impossible d’ouvrir la partition',
    message: 'Une erreur inattendue est survenue pendant l’ouverture du fichier. Réessayez en rechargeant la page.',
  }
}
