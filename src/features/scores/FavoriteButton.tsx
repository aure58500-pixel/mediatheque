import { Star } from 'lucide-react'
import { m } from 'motion/react'
import { cn } from '@/lib/cn'
import { useToggleFavorite } from '@/lib/data/scores'
import type { Score } from '@/lib/storage/types'

interface FavoriteButtonProps {
  score: Score
  className?: string
  size?: number
  /** Visual variant used on top of a thumbnail. */
  overlay?: boolean
}

export function FavoriteButton({ score, className, size = 16, overlay }: FavoriteButtonProps) {
  const toggleFavorite = useToggleFavorite()
  const active = score.favoritedAt !== null
  const label = active ? `Retirer « ${score.title} » des favoris` : `Ajouter « ${score.title} » aux favoris`

  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        toggleFavorite(score)
      }}
      className={cn(
        'relative z-10 inline-flex items-center justify-center rounded-full transition-[background-color,color,opacity,transform] duration-150 active:scale-90',
        overlay
          ? 'size-8 bg-white/90 text-black shadow-[0_1px_3px_rgb(0_0_0/0.18)] backdrop-blur hover:bg-white'
          : 'size-8 text-fg-3 hover:bg-subtle hover:text-fg',
        active && !overlay && 'text-fg',
        className,
      )}
    >
      <m.span
        key={active ? 'on' : 'off'}
        initial={{ scale: active ? 0.6 : 1 }}
        animate={{ scale: 1 }}
        transition={{ type: 'spring', stiffness: 500, damping: 18 }}
        className="flex"
      >
        <Star size={size} strokeWidth={1.5} className={cn(active && 'fill-current')} />
      </m.span>
    </button>
  )
}
