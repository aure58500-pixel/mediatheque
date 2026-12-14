import { ChevronLeft, FileWarning } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { Button, IconButton } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Feedback'
import { INVERTED_FILTER, useInvertedPages } from '@/features/scores/usePageAppearance'
import { useReaderPersistence, useScore } from '@/lib/data/scores'
import { useThumbnailUrl } from '@/lib/data/thumbnails'
import { useDocumentTitle } from '@/lib/hooks'
import { useSettings } from '@/lib/settings/hooks'
import type { Score } from '@/lib/storage/types'
import { useReaderDocument } from './useReaderDocument'
import { ReaderView, type ReaderInitialState } from './ReaderView'

export function ReaderPage() {
  const { scoreId } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { data: score, isPending } = useScore(scoreId)
  useDocumentTitle(score?.title ?? (isPending ? null : 'Partition introuvable'))

  const goBack = useCallback(() => {
    // Return to the previous page of the app, or to the library on a direct visit.
    if (location.key !== 'default') navigate(-1)
    else navigate('/bibliotheque', { replace: true })
  }, [location.key, navigate])

  if (isPending) {
    return (
      <ReaderFrame onBack={goBack}>
        <Spinner label="Ouverture de la partition" className="text-fg-3" />
      </ReaderFrame>
    )
  }
  if (!score) {
    return (
      <ReaderFrame onBack={goBack}>
        <ReaderMessage
          title="Partition introuvable"
          message="Cette partition n’existe pas ou a été supprimée de cet appareil."
          action={<Button onClick={() => navigate('/bibliotheque')}>Ouvrir la bibliothèque</Button>}
        />
      </ReaderFrame>
    )
  }
  return <Reader key={score.id} score={score} onBack={goBack} />
}

/** PDF / image reader; also used by the cloud library for books and documents. */
export function Reader({ score, onBack }: { score: Score; onBack: () => void }) {
  const prefs = useSettings((settings) => settings.reader)
  // Values captured when the score is opened; later saves must not move the view.
  const [initial] = useState<ReaderInitialState>(() => {
    const reading = prefs.resumePosition ? score.reading : null
    return {
      reading,
      fitMode: reading?.fitMode ?? prefs.fitMode,
      zoom: reading?.zoom ?? 1,
      speed: score.autoScrollSpeed ?? prefs.defaultSpeed,
    }
  })
  const state = useReaderDocument(score)
  const thumbnailUrl = useThumbnailUrl(score.id)
  const { markOpened } = useReaderPersistence()

  useEffect(() => {
    void markOpened(score.id)
  }, [markOpened, score.id])

  if (state.status === 'ready') {
    return (
      <ReaderView
        score={score}
        document={state.document}
        initial={initial}
        thumbnailUrl={thumbnailUrl}
        onBack={onBack}
      />
    )
  }

  return (
    <ReaderFrame onBack={onBack} title={score.title} artist={score.artist}>
      {state.status === 'loading' ? (
        <LoadingPage thumbnailUrl={thumbnailUrl} aspectRatio={score.aspectRatio} />
      ) : (
        <ReaderMessage
          title={state.title}
          message={state.message}
          action={
            <Button variant="secondary" onClick={onBack}>
              Retour
            </Button>
          }
        />
      )}
    </ReaderFrame>
  )
}

export function ReaderFrame({
  onBack,
  title,
  artist,
  children,
}: {
  onBack: () => void
  title?: string
  artist?: string
  children: ReactNode
}) {
  return (
    <div className="fixed inset-0 flex flex-col bg-backdrop text-fg">
      <header className="glass pt-safe relative z-10 border-b border-line">
        <div className="flex h-14 items-center gap-2 px-2 sm:px-3">
          <IconButton label="Retour" onClick={onBack} icon={<ChevronLeft size={22} strokeWidth={1.5} />} />
          {title && (
            <div className="min-w-0">
              <h1 className="truncate text-[15px] leading-5 font-semibold">{title}</h1>
              {artist && <p className="truncate text-[13px] leading-4 text-fg-2">{artist}</p>}
            </div>
          )}
        </div>
      </header>
      <div className="flex min-h-0 flex-1 items-center justify-center p-6">{children}</div>
    </div>
  )
}

/** Real loading state: the stored first-page preview while the document is parsed. */
function LoadingPage({ thumbnailUrl, aspectRatio }: { thumbnailUrl: string | null; aspectRatio: number }) {
  const inverted = useInvertedPages()
  return (
    <div
      className="relative max-h-full w-full max-w-[min(560px,90vw)] overflow-hidden rounded-[2px] bg-paper shadow-paper animate-fade-in"
      style={{ aspectRatio: String(aspectRatio || 0.707), filter: inverted ? INVERTED_FILTER : undefined }}
    >
      {thumbnailUrl && <img src={thumbnailUrl} alt="" className="absolute inset-0 h-full w-full object-cover object-top" />}
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="rounded-full bg-white/90 p-3 text-black/60 shadow-soft">
          <Spinner size={20} label="Chargement de la partition" />
        </span>
      </div>
    </div>
  )
}

export function ReaderMessage({ title, message, action }: { title: string; message: string; action?: ReactNode }) {
  return (
    <div className="flex max-w-sm flex-col items-center text-center animate-fade-in" role="alert">
      <span className="flex size-14 items-center justify-center rounded-full text-fg-2 ring-1 ring-line-strong ring-inset">
        <FileWarning size={24} strokeWidth={1.5} />
      </span>
      <h2 className="mt-6 text-[17px] font-semibold tracking-[-0.015em]">{title}</h2>
      <p className="mt-2 text-[15px] leading-relaxed text-fg-2">{message}</p>
      {action && <div className="mt-7">{action}</div>}
    </div>
  )
}
