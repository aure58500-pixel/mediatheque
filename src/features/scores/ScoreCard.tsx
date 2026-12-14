import { memo } from 'react'
import { Link } from 'react-router'
import { cn } from '@/lib/cn'
import { formatPages } from '@/lib/format'
import type { Collection, Score } from '@/lib/storage/types'
import { readingProgress } from './filters'
import { FavoriteButton } from './FavoriteButton'
import { ScoreActionsMenu } from './ScoreActionsMenu'
import { ScoreThumbnail } from './ScoreThumbnail'

interface ScoreCardProps {
  score: Score
  /** Shows the reading progress instead of the page count. */
  showProgress?: boolean
  collection?: Collection
  eager?: boolean
  className?: string
}

export const ScoreCard = memo(function ScoreCard({ score, showProgress, collection, eager, className }: ScoreCardProps) {
  const progress = showProgress ? readingProgress(score) : null
  const favorite = score.favoritedAt !== null
  const resumeLabel = showProgress && score.reading ? `Page ${score.reading.page + 1} sur ${score.pageCount}` : null
  const meta = formatPages(score.pageCount)

  return (
    <article className={cn('group/card relative flex min-w-0 flex-col', className)}>
      <div className="relative">
        <ScoreThumbnail
          score={score}
          eager={eager}
          className={cn(
            'aspect-[3/4] w-full rounded-[10px] ring-1 ring-black/[0.07] transition-[transform,box-shadow] duration-300 ease-out-soft dark:ring-white/[0.06]',
            'shadow-[0_1px_2px_rgb(0_0_0/0.04)] group-hover/card:-translate-y-0.5 group-hover/card:shadow-soft',
          )}
        />
        {progress !== null && (
          <div className="absolute inset-x-2.5 bottom-2.5 h-[3px] overflow-hidden rounded-full bg-black/10" aria-hidden>
            <div className="h-full rounded-full bg-black/70" style={{ width: `${Math.max(4, progress * 100)}%` }} />
          </div>
        )}
        <FavoriteButton
          score={score}
          overlay
          size={15}
          className={cn(
            'absolute top-2 right-2',
            !favorite &&
              'can-hover:opacity-0 can-hover:group-hover/card:opacity-100 can-hover:group-focus-within/card:opacity-100',
          )}
        />
      </div>

      <div className="relative mt-3">
        <div className="min-w-0">
          <h3 className="truncate pr-7 text-sm leading-5 font-medium text-fg" title={score.title}>
            <Link
              to={`/partition/${score.id}`}
              className="outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:outline-2 focus-visible:after:outline-offset-4 focus-visible:after:outline-fg"
            >
              {score.title}
            </Link>
          </h3>
          {resumeLabel ? (
            // “Resume” cards: the progress gets its own line.
            <>
              {score.artist && (
                <p className="mt-0.5 truncate text-[13px] leading-5 text-fg-2" title={score.artist}>
                  {score.artist}
                </p>
              )}
              <p className="text-[13px] leading-5 text-fg-3 tabular">{resumeLabel}</p>
            </>
          ) : (
            <p className="mt-0.5 flex min-w-0 text-[13px] leading-5 whitespace-nowrap">
              {score.artist && (
                <>
                  <span className="truncate text-fg-2" title={score.artist}>
                    {score.artist}
                  </span>
                  <span className="px-1 text-fg-3" aria-hidden>
                    ·
                  </span>
                </>
              )}
              <span className="shrink-0 text-fg-3">{meta}</span>
            </p>
          )}
        </div>
        <ScoreActionsMenu score={score} collection={collection} className="absolute -top-1.5 -right-1.5" />
      </div>
    </article>
  )
})
