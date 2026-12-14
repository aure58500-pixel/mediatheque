import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/cn'
import { useMediaThumbnail } from '@/lib/media/hooks'
import { KINDS } from '@/lib/media/kinds'
import type { MediaItem } from '@/lib/media/types'
import { SHAPE_CLASS } from './meta'

interface MediaThumbProps {
  item: MediaItem
  shape?: keyof typeof SHAPE_CLASS
  className?: string
  eager?: boolean
  /** Title drawn on posters without artwork. */
  showTitle?: boolean
}

/** Poster, cover or first page, loaded when it approaches the viewport. */
export function MediaThumb({ item, shape = KINDS[item.kind].shape, className, eager, showTitle }: MediaThumbProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(eager ?? false)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    if (near) return
    const element = ref.current
    if (!element || typeof IntersectionObserver === 'undefined') {
      setNear(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true)
          observer.disconnect()
        }
      },
      { rootMargin: '400px' },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [near])

  const url = useMediaThumbnail(item, near)
  const Icon = KINDS[item.kind].icon
  const paper = item.kind === 'score' || item.kind === 'ebook' || item.kind === 'document'

  return (
    <div ref={ref} className={cn('relative overflow-hidden', paper ? 'bg-paper' : 'bg-subtle', SHAPE_CLASS[shape], className)}>
      {url ? (
        <img
          src={url}
          alt=""
          draggable={false}
          decoding="async"
          onLoad={() => setLoaded(true)}
          className={cn(
            'absolute inset-0 h-full w-full object-cover transition-opacity duration-300 select-none',
            paper && 'object-top',
            loaded ? 'opacity-100' : 'opacity-0',
          )}
        />
      ) : (
        <div className={cn('absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center', paper ? 'text-black/30' : 'text-fg-3')}>
          <Icon size={shape === 'landscape' ? 26 : 24} strokeWidth={1.25} />
          {showTitle && <span className="line-clamp-3 text-[13px] leading-snug font-medium text-fg-2">{item.title}</span>}
        </div>
      )}
    </div>
  )
}
