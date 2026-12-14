import { AnimatePresence, m } from 'motion/react'
import type { LibraryView } from '@/lib/settings/store'
import type { Collection, Score } from '@/lib/storage/types'
import { ScoreCard } from './ScoreCard'
import { ScoreRow } from './ScoreRow'

interface ScoreViewProps {
  scores: Score[]
  collection?: Collection
}

/** Layout animations are skipped for very large libraries to stay smooth. */
const LAYOUT_ANIMATION_LIMIT = 120

const item = {
  initial: { opacity: 0, scale: 0.98 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, scale: 0.98 },
  transition: { duration: 0.22, ease: [0.22, 1, 0.36, 1] as const },
}

export function ScoreGrid({ scores, collection }: ScoreViewProps) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-x-5 gap-y-8 sm:grid-cols-[repeat(auto-fill,minmax(172px,1fr))] sm:gap-x-6 sm:gap-y-10">
      <AnimatePresence initial={false} mode="popLayout">
        {scores.map((score, index) => (
          <m.li
            key={score.id}
            {...item}
            layout={scores.length <= LAYOUT_ANIMATION_LIMIT}
            className="min-w-0"
          >
            <ScoreCard score={score} collection={collection} eager={index < 12} />
          </m.li>
        ))}
      </AnimatePresence>
    </ul>
  )
}

export function ScoreList({ scores, collection }: ScoreViewProps) {
  return (
    <div>
      <div
        aria-hidden
        className="hidden items-center gap-5 border-b border-line px-3 pb-2.5 text-xs font-medium text-fg-3 md:flex"
      >
        <span className="w-10 shrink-0" />
        <span className="flex-1">Titre</span>
        <span className="hidden w-44 lg:block">Collections</span>
        <span className="w-20">Pages</span>
        <span className="hidden w-28 xl:block">Ajoutée le</span>
        <span className="w-[68px]" />
      </div>
      <ul className="mt-1.5 -mx-3 md:mx-0">
        {scores.map((score) => (
          <ScoreRow key={score.id} score={score} collection={collection} />
        ))}
      </ul>
    </div>
  )
}

export function ScoreCollectionView({ view, ...props }: ScoreViewProps & { view: LibraryView }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <m.div
        key={view}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
      >
        {view === 'grid' ? <ScoreGrid {...props} /> : <ScoreList {...props} />}
      </m.div>
    </AnimatePresence>
  )
}
