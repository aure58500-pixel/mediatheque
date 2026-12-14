import { memo, useEffect, useRef, useState, type CSSProperties } from 'react'
import { Spinner } from '@/components/ui/Feedback'
import { isRenderingCancelled, type PDFDocumentProxy } from '@/lib/pdf/pdfjs'
import { cn } from '@/lib/cn'
import type { PageSize } from './layout'
import type { RenderScheduler } from './renderScheduler'
import type { ReaderDocument } from './useReaderDocument'

/** Upper bound for one canvas (iOS refuses canvases above ~16.7 M pixels). */
const MAX_CANVAS_PIXELS =
  typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0 ? 8_388_608 : 16_777_216

interface PageViewProps {
  index: number
  size: PageSize
  cumulative: number
  document: ReaderDocument
  /** Committed CSS scale (CSS pixels per page unit). */
  scale: number
  /** Whether the page is close enough to the viewport to be rendered. */
  active: boolean
  scheduler: RenderScheduler
  filter: string | undefined
  placeholderUrl: string | null
  pageCount: number
}

export const PageView = memo(function PageView({
  index,
  size,
  cumulative,
  document: doc,
  scale,
  active,
  scheduler,
  filter,
  placeholderUrl,
  pageCount,
}: PageViewProps) {
  const style = {
    '--i': index,
    '--w': size.width,
    '--h': size.height,
    '--c': cumulative,
  } as CSSProperties

  return (
    <div
      className="reader-page"
      style={style}
      role="img"
      aria-label={`Page ${index + 1} sur ${pageCount}`}
      data-page={index}
    >
      <div className="absolute inset-0 overflow-hidden bg-paper" style={filter ? { filter } : undefined}>
        {doc.kind === 'image' ? (
          <img
            src={doc.url}
            alt=""
            draggable={false}
            decoding="async"
            className="absolute inset-0 h-full w-full select-none"
          />
        ) : (
          <PdfCanvas
            pdf={doc.pdf}
            index={index}
            scale={scale}
            active={active}
            scheduler={scheduler}
            placeholderUrl={placeholderUrl}
          />
        )}
      </div>
    </div>
  )
})

interface PdfCanvasProps {
  pdf: PDFDocumentProxy
  index: number
  scale: number
  active: boolean
  scheduler: RenderScheduler
  placeholderUrl: string | null
}

function releaseCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 0
  canvas.height = 0
  canvas.remove()
}

/**
 * Renders a PDF page into a canvas sized for the screen density. A new canvas
 * replaces the previous one only once it is fully drawn: zooming never flashes.
 */
function PdfCanvas({ pdf, index, scale, active, scheduler, placeholderUrl }: PdfCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const renderedScale = useRef(0)
  const [state, setState] = useState<'idle' | 'ready' | 'error'>('idle')

  useEffect(() => {
    if (!active) return
    if (canvasRef.current && Math.abs(renderedScale.current - scale) < 1e-4) return

    let cancelled = false
    let cancelJob: (() => void) | null = null
    let task: { cancel: () => void } | null = null
    // Re-renders after a zoom wait for the gesture to settle; first renders start at once.
    const delay = canvasRef.current ? 160 : 0

    const timer = window.setTimeout(() => {
      cancelJob = scheduler.schedule(index, async () => {
        if (cancelled) return
        const page = await pdf.getPage(index + 1)
        if (cancelled) return
        const base = page.getViewport({ scale: 1 })
        const density = Math.min(window.devicePixelRatio || 1, 3)
        const ideal = scale * density
        const limit = Math.sqrt(MAX_CANVAS_PIXELS / (base.width * base.height))
        const viewport = page.getViewport({ scale: Math.min(ideal, limit) })

        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        canvas.className = 'absolute inset-0 h-full w-full'
        canvas.setAttribute('aria-hidden', 'true')

        const renderTask = page.render({ canvas, viewport })
        task = renderTask
        try {
          await renderTask.promise
        } catch (error) {
          releaseCanvas(canvas)
          if (!cancelled && !isRenderingCancelled(error)) setState('error')
          return
        }
        if (cancelled || !hostRef.current) {
          releaseCanvas(canvas)
          return
        }
        hostRef.current.append(canvas)
        if (canvasRef.current) releaseCanvas(canvasRef.current)
        canvasRef.current = canvas
        renderedScale.current = scale
        setState('ready')
      })
    }, delay)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
      cancelJob?.()
      task?.cancel()
    }
  }, [active, scale, pdf, index, scheduler])

  // Free the memory of pages that left the viewport.
  useEffect(() => {
    if (active) return
    if (canvasRef.current) {
      releaseCanvas(canvasRef.current)
      canvasRef.current = null
      renderedScale.current = 0
      setState('idle')
    }
    void pdf
      .getPage(index + 1)
      .then((page) => page.cleanup())
      .catch(() => undefined)
  }, [active, pdf, index])

  useEffect(
    () => () => {
      if (canvasRef.current) releaseCanvas(canvasRef.current)
      canvasRef.current = null
    },
    [],
  )

  return (
    <div ref={hostRef} className="absolute inset-0">
      {state !== 'ready' && placeholderUrl && (
        <img src={placeholderUrl} alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover object-top" />
      )}
      {state === 'idle' && !placeholderUrl && active && (
        <div className="absolute inset-0 flex items-center justify-center text-black/30 [animation:fade-in_0.3s_0.4s_both]">
          <Spinner size={20} />
        </div>
      )}
      {state === 'error' && (
        <div className={cn('absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-black/60')}>
          Cette page n’a pas pu être affichée.
        </div>
      )}
    </div>
  )
}
