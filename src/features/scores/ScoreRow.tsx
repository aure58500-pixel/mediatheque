import { memo } from 'react'
import { Link } from 'react-router'
import { cn } from '@/lib/cn'
import { useCollections } from '@/lib/data/collections'
import { formatDate, formatPages } from '@/lib/format'
import type { Collection, Score } from '@/lib/storage/types'
import { FavoriteButton } from './FavoriteButton'
import { ScoreActionsMenu } from './ScoreActionsMenu'
import { ScoreThumbnail } from './ScoreThumbnail'

interface ScoreRowProps {
  score: Score
  collection?: Collection
}

export const ScoreRow = memo(function ScoreRow({ score, collection }: ScoreRowProps) {
  const { data: collections = [] } = useCollections()
  const names = collections.filter((item) => score.collectionIds.includes(item.id)).map((item) => item.name)

  return (
    <li className="group/row relative flex items-center gap-4 rounded-xl px-3 py-2.5 transition-colors duration-150 hover:bg-surface sm:gap-5">
      <ScoreThumbnail
        score={score}
        className="aspect-[3/4] w-10 shrink-0 rounded-[5px] ring-1 ring-black/[0.08] dark:ring-white/[0.06]"
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-fg">
          <Link
            to={`/partition/${score.id}`}
            className="outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:outline-2 focus-visible:after:outline-offset-[-2px] focus-visible:after:outline-fg"
          >
            {score.title}
          </Link>
        </p>
        <p className="mt-0.5 truncate text-[13px] text-fg-2">
          {score.artist || <span className="text-fg-3">Artiste inconnu</span>}
          <span className="text-fg-3 md:hidden"> · {formatPages(score.pageCount)}</span>
        </p>
      </div>
      <p className="hidden w-44 truncate text-[13px] text-fg-2 lg:block">
        {names.length > 0 ? names.join(', ') : <span className="text-fg-3">—</span>}
      </p>
      <p className="hidden w-20 text-[13px] text-fg-2 tabular md:block">{formatPages(score.pageCount)}</p>
      <p className="hidden w-28 text-[13px] text-fg-3 tabular xl:block">{formatDate(score.createdAt)}</p>
      <div className="flex shrink-0 items-center">
        <FavoriteButton
          score={score}
          className={cn(
            score.favoritedAt === null &&
              'can-hover:opacity-0 can-hover:group-hover/row:opacity-100 can-hover:group-focus-within/row:opacity-100',
          )}
        />
        <ScoreActionsMenu score={score} collection={collection} />
      </div>
    </li>
  )
})
