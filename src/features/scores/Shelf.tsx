import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { IconButton } from '@/components/ui/Button'
import { cn } from '@/lib/cn'
import type { Score } from '@/lib/storage/types'
import { ScoreCard } from './ScoreCard'

interface ShelfProps {
  title: string
  scores: Score[]
  showProgress?: boolean
  action?: ReactNode
  empty?: ReactNode
}

/** Horizontal row of scores with scroll snapping and arrow controls. */
export function Shelf({ title, scores, showProgress, action, empty }: ShelfProps) {
  const scrollerRef = useRef<HTMLUListElement>(null)
  const [edges, setEdges] = useState({ start: true, end: true })

  const updateEdges = useCallback(() => {
    const element = scrollerRef.current
    if (!element) return
    const start = element.scrollLeft <= 4
    const end = element.scrollLeft + element.clientWidth >= element.scrollWidth - 4
    setEdges((current) => (current.start === start && current.end === end ? current : { start, end }))
  }, [])

  useEffect(() => {
    const element = scrollerRef.current
    if (!element) return
    updateEdges()
    const observer = new ResizeObserver(updateEdges)
    observer.observe(element)
    return () => observer.disconnect()
  }, [updateEdges, scores.length])

  const scrollByPage = (direction: 1 | -1) => {
    const element = scrollerRef.current
    if (!element) return
    element.scrollBy({ left: direction * element.clientWidth * 0.85, behavior: 'smooth' })
  }

  const scrollable = !(edges.start && edges.end)

  return (
    <section aria-label={title}>
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-fg">{title}</h2>
        <div className="flex items-center gap-1">
          {action}
          {scrollable && scores.length > 0 && (
            <div className="ml-1 hidden items-center gap-0.5 can-hover:flex">
              <IconButton
                label="Précédent"
                size="sm"
                noTooltip
                disabled={edges.start}
                onClick={() => scrollByPage(-1)}
                icon={<ChevronLeft size={17} strokeWidth={1.5} />}
              />
              <IconButton
                label="Suivant"
                size="sm"
                noTooltip
                disabled={edges.end}
                onClick={() => scrollByPage(1)}
                icon={<ChevronRight size={17} strokeWidth={1.5} />}
              />
            </div>
          )}
        </div>
      </div>
      {scores.length === 0 ? (
        empty
      ) : (
        <ul
          ref={scrollerRef}
          onScroll={updateEdges}
          className={cn(
            'no-scrollbar -mx-5 flex snap-x snap-mandatory scroll-px-5 gap-5 overflow-x-auto px-5 pt-1 pb-2 sm:-mx-8 sm:scroll-px-8 sm:gap-6 sm:px-8 lg:-mx-12 lg:scroll-px-12 lg:px-12',
          )}
        >
          {scores.map((score, index) => (
            <li key={score.id} className="w-[148px] shrink-0 snap-start sm:w-[172px]">
              <ScoreCard score={score} showProgress={showProgress} eager={index < 8} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
