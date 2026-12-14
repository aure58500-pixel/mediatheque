import { FileText } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/cn'
import { useThumbnailUrl } from '@/lib/data/thumbnails'
import type { Score } from '@/lib/storage/types'
import { INVERTED_FILTER, useInvertedPages } from './usePageAppearance'

interface ScoreThumbnailProps {
  score: Score
  className?: string
  /** Load immediately instead of waiting for the thumbnail to approach the viewport. */
  eager?: boolean
}

/** First-page preview, loaded lazily from storage when it nears the viewport. */
export function ScoreThumbnail({ score, className, eager }: ScoreThumbnailProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(eager ?? false)
  const [loaded, setLoaded] = useState(false)
  const inverted = useInvertedPages()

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

  const url = useThumbnailUrl(score.id, near)

  return (
    <div
      ref={ref}
      className={cn('relative overflow-hidden bg-paper', className)}
      style={inverted ? { filter: INVERTED_FILTER } : undefined}
    >
      {url ? (
        <img
          src={url}
          alt=""
          draggable={false}
          decoding="async"
          onLoad={() => setLoaded(true)}
          className={cn(
            'absolute inset-0 h-full w-full object-cover object-top transition-opacity duration-300 select-none',
            loaded ? 'opacity-100' : 'opacity-0',
          )}
        />
      ) : (
        near && (
          <div className="absolute inset-0 flex items-center justify-center text-black/25">
            <FileText size={22} strokeWidth={1.25} />
          </div>
        )
      )}
    </div>
  )
}
