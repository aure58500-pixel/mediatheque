/**
 * `/lire/:id`: books and documents. PDF and images reuse the score reader
 * (zoom, fit, dark pages, keyboard, saved position); EPUB has its own
 * reader; plain text is shown as is; other formats are downloaded.
 */
import { Download } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Feedback'
import { Reader, ReaderFrame, ReaderMessage } from '@/features/reader/ReaderPage'
import { mediaToScore } from '@/lib/cloud/CloudScoreStorage'
import { downloadOriginal, fetchObject } from '@/lib/cloud/files'
import { useLibrary } from '@/lib/cloud/context'
import { useDocumentTitle } from '@/lib/hooks'
import { useMediaItem } from '@/lib/media/hooks'
import { KINDS } from '@/lib/media/kinds'
import type { MediaItem } from '@/lib/media/types'
import { FORMATS } from '@/shared/formats'
import { EpubReader } from './EpubReader'

function TextViewer({ item, onBack }: { item: MediaItem; onBack: () => void }) {
  const [text, setText] = useState<string | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    let cancelled = false
    fetchObject(item.storagePath)
      .then((blob) => blob.text())
      .then((content) => !cancelled && setText(content))
      .catch(() => !cancelled && setError(true))
    return () => {
      cancelled = true
    }
  }, [item.storagePath])
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-canvas">
      <ReaderFrame onBack={onBack} title={item.title} artist={item.file.name}>
        {error ? (
          <ReaderMessage title="Lecture impossible" message="Ce document n’a pas pu être téléchargé." />
        ) : text === null ? (
          <Spinner label="Chargement du document" />
        ) : (
          <pre className="h-full w-full max-w-3xl overflow-auto rounded-xl bg-surface p-6 font-mono text-[13px] leading-relaxed whitespace-pre-wrap text-fg ring-1 ring-line">
            {text}
          </pre>
        )}
      </ReaderFrame>
    </div>
  )
}

export function ReadPage() {
  const { mediaId } = useParams()
  const item = useMediaItem(mediaId)
  const { status } = useLibrary()
  const navigate = useNavigate()
  const location = useLocation()
  useDocumentTitle(item?.title ?? null)

  const back = useCallback(() => {
    if (location.key !== 'default') navigate(-1)
    else navigate(item ? KINDS[item.kind].route : '/', { replace: true })
  }, [item, location.key, navigate])

  if (!item) {
    return (
      <ReaderFrame onBack={back}>
        {status === 'loading' ? <Spinner label="Chargement" /> : <ReaderMessage title="Introuvable" message="Ce livre ou ce document n’existe pas ou a été supprimé." />}
      </ReaderFrame>
    )
  }
  const format = item.file.format
  if (format === 'epub') return <EpubReader key={item.id} item={item} onBack={back} />
  if (format === 'pdf' || FORMATS[format].family === 'image') return <Reader key={item.id} score={mediaToScore(item)} onBack={back} />
  if (format === 'text') return <TextViewer item={item} onBack={back} />
  return (
    <ReaderFrame onBack={back} title={item.title}>
      <ReaderMessage
        title="Aperçu indisponible"
        message={`Les fichiers ${FORMATS[format].label} ne s’affichent pas dans le navigateur. Téléchargez l’original pour l’ouvrir.`}
        action={
          <Button onClick={() => void downloadOriginal(item.id)}>
            <Download size={16} /> Télécharger
          </Button>
        }
      />
    </ReaderFrame>
  )
}
