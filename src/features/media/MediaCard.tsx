import { ChevronLeft, ChevronRight, Play, Star } from 'lucide-react'
import { m } from 'motion/react'
import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { IconButton } from '@/components/ui/Button'
import { cn } from '@/lib/cn'
import { useMediaActions } from '@/lib/media/hooks'
import { KINDS } from '@/lib/media/kinds'
import type { MediaItem } from '@/lib/media/types'
import { MediaMenu } from './MediaMenu'
import { mediaMeta, progressFraction, type SHAPE_CLASS } from './meta'
import { MediaThumb } from './MediaThumb'
import { useOpenMedia } from './open'

interface MediaCardProps {
  item: MediaItem
  shape?: keyof typeof SHAPE_CLASS
  queue?: MediaItem[]
  eager?: boolean
  className?: string
  /** Replaces the meta line (e.g. “Reste 42 min”). */
  meta?: ReactNode
}

export const MediaCard = memo(function MediaCard({ item, shape, queue, eager, className, meta }: MediaCardProps) {
  const open = useOpenMedia()
  const { toggleFavorite } = useMediaActions()
  const progress = progressFraction(item)
  const favorite = item.favoritedAt !== null
  const playable = ['movie', 'episode', 'video', 'music', 'audiobook'].includes(item.kind)
  const line = meta ?? mediaMeta(item)

  return (
    <article className={cn('group/card relative flex min-w-0 flex-col', className)}>
      <div className="relative">
        {/* The whole artwork opens the media; the title button is the keyboard control. */}
        <div className="cursor-pointer" onClick={() => open(item, { queue })} aria-hidden>
          <MediaThumb
            item={item}
            shape={shape}
            eager={eager}
            showTitle={item.kind === 'movie' || item.kind === 'episode'}
            className="w-full rounded-[10px] ring-1 ring-black/[0.07] transition-[transform,box-shadow] duration-300 ease-out-soft group-hover/card:-translate-y-0.5 group-hover/card:shadow-soft dark:ring-white/[0.06]"
          />
        </div>
        {playable && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 can-hover:group-hover/card:opacity-100"
          >
            <span className="flex size-12 items-center justify-center rounded-full bg-white/90 text-black shadow-float backdrop-blur">
              <Play size={20} className="translate-x-px fill-current" />
            </span>
          </span>
        )}
        {progress !== null && (
          <div className="absolute inset-x-2.5 bottom-2.5 h-[3px] overflow-hidden rounded-full bg-black/25" aria-hidden>
            <div className="h-full rounded-full bg-white" style={{ width: `${Math.max(4, progress * 100)}%` }} />
          </div>
        )}
        <button
          type="button"
          aria-label={favorite ? `Retirer « ${item.title} » des favoris` : `Ajouter « ${item.title} » aux favoris`}
          aria-pressed={favorite}
          onClick={(event) => {
            event.stopPropagation()
            void toggleFavorite(item)
          }}
          className={cn(
            'absolute top-2 right-2 z-10 inline-flex size-8 items-center justify-center rounded-full bg-white/90 text-black shadow-[0_1px_3px_rgb(0_0_0/0.18)] backdrop-blur transition-[opacity,transform] duration-150 hover:bg-white active:scale-90',
            !favorite && 'can-hover:opacity-0 can-hover:group-hover/card:opacity-100 can-hover:group-focus-within/card:opacity-100',
          )}
        >
          <m.span key={favorite ? 'on' : 'off'} initial={{ scale: favorite ? 0.6 : 1 }} animate={{ scale: 1 }} className="flex">
            <Star size={15} strokeWidth={1.5} className={cn(favorite && 'fill-current')} />
          </m.span>
        </button>
      </div>
      <div className="relative mt-3">
        <h3 className="truncate pr-7 text-sm leading-5 font-medium text-fg" title={item.title}>
          <button
            type="button"
            onClick={() => open(item, { queue })}
            className="max-w-full truncate text-left outline-none focus-visible:rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg"
          >
            {item.title}
          </button>
        </h3>
        <p className="mt-0.5 truncate text-[13px] leading-5 text-fg-2">{line || KINDS[item.kind].singular}</p>
        <MediaMenu item={item} queue={queue} className="absolute -top-1.5 -right-1.5 z-10" />
      </div>
    </article>
  )
})

interface MediaShelfProps {
  title: string
  items: MediaItem[]
  shape?: keyof typeof SHAPE_CLASS
  action?: ReactNode
  empty?: ReactNode
  meta?: (item: MediaItem) => ReactNode
}

const SHELF_WIDTH = {
  poster: 'w-[140px] sm:w-[164px]',
  page: 'w-[140px] sm:w-[164px]',
  square: 'w-[150px] sm:w-[176px]',
  landscape: 'w-[220px] sm:w-[260px]',
} as const

/** Horizontal row with scroll snapping and arrows (same behaviour as the score shelves). */
export function MediaShelf({ title, items, shape, action, empty, meta }: MediaShelfProps) {
  const scroller = useRef<HTMLUListElement>(null)
  const [edges, setEdges] = useState({ start: true, end: true })

  const update = useCallback(() => {
    const element = scroller.current
    if (!element) return
    const start = element.scrollLeft <= 4
    const end = element.scrollLeft + element.clientWidth >= element.scrollWidth - 4
    setEdges((current) => (current.start === start && current.end === end ? current : { start, end }))
  }, [])

  useEffect(() => {
    const element = scroller.current
    if (!element) return
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [update, items.length])

  const page = (direction: 1 | -1) => scroller.current?.scrollBy({ left: direction * scroller.current.clientWidth * 0.85, behavior: 'smooth' })

  return (
    <section aria-label={title}>
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-fg">{title}</h2>
        <div className="flex items-center gap-1">
          {action}
          {!(edges.start && edges.end) && items.length > 0 && (
            <div className="ml-1 hidden items-center gap-0.5 can-hover:flex">
              <IconButton label="Précédent" size="sm" noTooltip disabled={edges.start} onClick={() => page(-1)} icon={<ChevronLeft size={17} strokeWidth={1.5} />} />
              <IconButton label="Suivant" size="sm" noTooltip disabled={edges.end} onClick={() => page(1)} icon={<ChevronRight size={17} strokeWidth={1.5} />} />
            </div>
          )}
        </div>
      </div>
      {items.length === 0 ? (
        empty
      ) : (
        <ul
          ref={scroller}
          onScroll={update}
          className="no-scrollbar -mx-5 flex snap-x snap-mandatory scroll-px-5 gap-5 overflow-x-auto px-5 pt-1 pb-2 sm:-mx-8 sm:scroll-px-8 sm:gap-6 sm:px-8 lg:-mx-12 lg:scroll-px-12 lg:px-12"
        >
          {items.map((item, index) => {
            const itemShape = shape ?? KINDS[item.kind].shape
            return (
              <li key={item.id} className={cn('shrink-0 snap-start', SHELF_WIDTH[itemShape])}>
                <MediaCard item={item} shape={itemShape} eager={index < 8} meta={meta?.(item)} queue={item.kind === 'music' ? items.filter((entry) => entry.kind === 'music') : undefined} />
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

const GRID_CLASS = {
  poster: 'grid-cols-[repeat(auto-fill,minmax(140px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(164px,1fr))]',
  page: 'grid-cols-[repeat(auto-fill,minmax(140px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(164px,1fr))]',
  square: 'grid-cols-[repeat(auto-fill,minmax(150px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(176px,1fr))]',
  landscape: 'grid-cols-[repeat(auto-fill,minmax(220px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(260px,1fr))]',
} as const

/** Responsive grid; off-screen cards are skipped by the browser (content-visibility). */
export function MediaGrid({ items, shape, queue }: { items: MediaItem[]; shape: keyof typeof SHAPE_CLASS; queue?: MediaItem[] }) {
  return (
    <ul className={cn('grid gap-x-5 gap-y-8 sm:gap-x-6', GRID_CLASS[shape])}>
      {items.map((item, index) => (
        <li key={item.id} className="[contain-intrinsic-size:auto_320px] [content-visibility:auto]">
          <MediaCard item={item} shape={shape} eager={index < 12} queue={queue} />
        </li>
      ))}
    </ul>
  )
}
