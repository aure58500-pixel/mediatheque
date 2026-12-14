import { ChevronLeft, ChevronRight, Download, Images, Info, Plus, Star, Trash2, X } from 'lucide-react'
import { AnimatePresence, m } from 'motion/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { Button, IconButton } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Feedback'
import { LoadingBlock } from '@/features/catalog/common'
import { useMediaImport } from '@/features/media-import/context'
import { MediaThumb } from '@/features/media/MediaThumb'
import { cn } from '@/lib/cn'
import { downloadOriginal, fetchObject } from '@/lib/cloud/files'
import { useLibrary } from '@/lib/cloud/context'
import { formatBytes } from '@/lib/format'
import { useDocumentTitle } from '@/lib/hooks'
import { useLiveMedia, useMediaActions } from '@/lib/media/hooks'
import type { MediaItem } from '@/lib/media/types'

const month = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' })
const fullDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeStyle: 'short' })
const dateOf = (photo: MediaItem) => photo.takenAt ?? photo.createdAt

export function PhotosPage() {
  useDocumentTitle('Photos')
  const { status } = useLibrary()
  const photos = useLiveMedia('photo')
  const { browseFiles } = useMediaImport()
  const [params, setParams] = useSearchParams()
  const openId = params.get('photo')

  const sorted = useMemo(() => [...photos].sort((a, b) => dateOf(b) - dateOf(a)), [photos])
  const groups = useMemo(() => {
    const result: Array<{ label: string; photos: MediaItem[] }> = []
    for (const photo of sorted) {
      const label = month.format(dateOf(photo))
      const last = result.at(-1)
      if (last?.label === label) last.photos.push(photo)
      else result.push({ label, photos: [photo] })
    }
    return result
  }, [sorted])

  const open = (id: string | null) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (id) next.set('photo', id)
        else next.delete('photo')
        return next
      },
      { replace: Boolean(openId) },
    )

  return (
    <div className="space-y-8">
      <PageHeader
        title="Photos"
        subtitle={photos.length ? `${photos.length} photo${photos.length > 1 ? 's' : ''}` : undefined}
        actions={
          <Button onClick={() => browseFiles('photo')}>
            <Plus size={17} strokeWidth={1.75} /> Importer
          </Button>
        }
      />
      {status === 'loading' && photos.length === 0 ? (
        <LoadingBlock />
      ) : photos.length === 0 ? (
        <EmptyState
          size="lg"
          icon={<Images strokeWidth={1.5} />}
          title="Aucune photo"
          description="Importez vos photos (JPEG, PNG, HEIC, WebP…) : elles sont classées par date de prise de vue."
          actions={<Button onClick={() => browseFiles('photo')}>Importer des photos</Button>}
        />
      ) : (
        groups.map((group) => (
          <section key={group.label} aria-label={group.label}>
            <h2 className="mb-3 text-[15px] font-semibold first-letter:uppercase">{group.label}</h2>
            <ul className="grid grid-cols-3 gap-1 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] sm:gap-1.5">
              {group.photos.map((photo) => (
                <li key={photo.id} className="[contain-intrinsic-size:auto_150px] [content-visibility:auto]">
                  <button type="button" onClick={() => open(photo.id)} className="block w-full overflow-hidden rounded-[6px] focus-visible:outline-2 focus-visible:outline-offset-2" aria-label={`Ouvrir ${photo.title}`}>
                    <MediaThumb item={photo} shape="square" className="w-full transition-transform duration-300 hover:scale-[1.03]" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      <AnimatePresence>{openId && <Lightbox key="lightbox" photos={sorted} id={openId} onChange={open} />}</AnimatePresence>
    </div>
  )
}

function Lightbox({ photos, id, onChange }: { photos: MediaItem[]; id: string; onChange: (id: string | null) => void }) {
  const index = photos.findIndex((photo) => photo.id === id)
  const photo = photos[index]
  const { toggleFavorite, trash } = useMediaActions()
  // The loaded image is tied to its photo id, so moving to another photo resets it without an effect.
  const [loaded, setLoaded] = useState<{ id: string; url: string | null; failed: boolean } | null>(null)
  const current = photo && loaded?.id === photo.id ? loaded : null
  const url = current?.url ?? null
  const failed = current?.failed ?? false
  const [info, setInfo] = useState(false)
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null)
  const touch = useRef<number | null>(null)

  const go = useCallback((delta: number) => {
    const next = photos[index + delta]
    if (next) {
      setZoom(null)
      onChange(next.id)
    }
  }, [index, onChange, photos])

  useEffect(() => {
    if (!photo) return
    let objectUrl: string | null = null
    let cancelled = false
    fetchObject(photo.storagePath)
      .then((blob) => {
        if (cancelled) return
        objectUrl = URL.createObjectURL(blob)
        setLoaded({ id: photo.id, url: objectUrl, failed: false })
      })
      .catch(() => {
        if (!cancelled) setLoaded({ id: photo.id, url: null, failed: true })
      })
    // Prefetch the neighbours for instant navigation.
    for (const neighbour of [photos[index + 1], photos[index - 1]]) if (neighbour) void fetchObject(neighbour.storagePath).catch(() => undefined)
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [index, photo, photos])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') go(1)
      else if (event.key === 'ArrowLeft') go(-1)
      else if (event.key === 'Escape') onChange(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, onChange])

  if (!photo) return null

  return (
    <m.div
      role="dialog"
      aria-label={photo.title}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[70] flex flex-col bg-black text-white"
      onTouchStart={(event) => (touch.current = event.touches[0].clientX)}
      onTouchEnd={(event) => {
        if (touch.current === null || zoom) return
        const delta = event.changedTouches[0].clientX - touch.current
        if (Math.abs(delta) > 60) go(delta < 0 ? 1 : -1)
        touch.current = null
      }}
    >
      <header className="pt-safe flex shrink-0 items-center gap-1 px-2">
        <IconButton label="Fermer" onClick={() => onChange(null)} icon={<X size={22} strokeWidth={1.5} />} className="text-white hover:bg-white/15 hover:text-white" />
        <p className="min-w-0 flex-1 truncate text-sm text-white/80">
          {fullDate.format(dateOf(photo))} · {index + 1} / {photos.length}
        </p>
        <IconButton label={photo.favoritedAt ? 'Retirer des favoris' : 'Ajouter aux favoris'} onClick={() => void toggleFavorite(photo)} icon={<Star size={19} strokeWidth={1.5} className={cn(photo.favoritedAt && 'fill-current')} />} className="text-white hover:bg-white/15 hover:text-white" />
        <IconButton label="Informations" onClick={() => setInfo((value) => !value)} icon={<Info size={19} strokeWidth={1.5} />} className="text-white hover:bg-white/15 hover:text-white" />
        <IconButton label="Télécharger l’original" onClick={() => void downloadOriginal(photo.id).catch(() => toast.error('Téléchargement impossible.'))} icon={<Download size={19} strokeWidth={1.5} />} className="text-white hover:bg-white/15 hover:text-white" />
        <IconButton
          label="Mettre à la corbeille"
          onClick={() => {
            const next = photos[index + 1] ?? photos[index - 1]
            void trash([photo])
            onChange(next?.id ?? null)
          }}
          icon={<Trash2 size={19} strokeWidth={1.5} />}
          className="text-white hover:bg-white/15 hover:text-white"
        />
      </header>
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
        {!url && !failed && <MediaThumb item={photo} shape="square" eager className="absolute h-[60%] w-auto opacity-40 blur-sm" />}
        {!url && !failed && <Spinner size={28} label="Chargement de la photo" className="absolute" />}
        {failed && <p className="max-w-sm text-center text-sm text-white/70">Cette photo ne peut pas être affichée ici. Téléchargez l’original pour l’ouvrir.</p>}
        {url && (
          <img
            src={url}
            alt={photo.title}
            draggable={false}
            onError={() => setLoaded({ id: photo.id, url: null, failed: true })}
            onDoubleClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect()
              setZoom((value) => (value ? null : { x: ((event.clientX - rect.left) / rect.width) * 100, y: ((event.clientY - rect.top) / rect.height) * 100 }))
            }}
            className="max-h-full max-w-full object-contain transition-transform duration-300 select-none"
            style={zoom ? { transform: 'scale(2.2)', transformOrigin: `${zoom.x}% ${zoom.y}%` } : undefined}
          />
        )}
        {index > 0 && (
          <button type="button" onClick={() => go(-1)} aria-label="Photo précédente" className="absolute left-2 hidden size-11 items-center justify-center rounded-full bg-white/10 backdrop-blur hover:bg-white/20 sm:flex">
            <ChevronLeft size={22} />
          </button>
        )}
        {index < photos.length - 1 && (
          <button type="button" onClick={() => go(1)} aria-label="Photo suivante" className="absolute right-2 hidden size-11 items-center justify-center rounded-full bg-white/10 backdrop-blur hover:bg-white/20 sm:flex">
            <ChevronRight size={22} />
          </button>
        )}
        {info && (
          <aside className="absolute right-3 bottom-3 w-72 rounded-2xl bg-white/10 p-4 text-sm backdrop-blur-xl">
            <p className="truncate font-medium">{photo.file.name}</p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-white/80">
              <dt>Date</dt>
              <dd className="text-right">{fullDate.format(dateOf(photo))}</dd>
              {photo.width && (
                <>
                  <dt>Dimensions</dt>
                  <dd className="text-right tabular">
                    {photo.width} × {photo.height}
                  </dd>
                </>
              )}
              {photo.camera && (
                <>
                  <dt>Appareil</dt>
                  <dd className="truncate text-right">{photo.camera}</dd>
                </>
              )}
              <dt>Taille</dt>
              <dd className="text-right">{formatBytes(photo.file.size)}</dd>
            </dl>
          </aside>
        )}
      </div>
    </m.div>
  )
}
