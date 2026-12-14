import { FilePlus2, Upload } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useMediaQuery } from '@/lib/hooks'

interface DropZoneProps {
  onBrowse: () => void
  /** Files are currently dragged over the window. */
  active?: boolean
  compact?: boolean
  className?: string
}

export function DropZone({ onBrowse, active, compact, className }: DropZoneProps) {
  const finePointer = useMediaQuery('(hover: hover) and (pointer: fine)')

  if (compact) {
    return (
      <button
        type="button"
        onClick={onBrowse}
        className={cn(
          'flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong px-4 py-3 text-sm text-fg-2 transition-colors',
          'hover:border-fg-3 hover:bg-subtle hover:text-fg',
          active && 'border-fg bg-subtle text-fg',
          className,
        )}
      >
        <FilePlus2 size={17} strokeWidth={1.5} />
        {finePointer ? 'Ajouter d’autres fichiers — ou déposez-les ici' : 'Ajouter d’autres fichiers'}
      </button>
    )
  }

  return (
    <button
      type="button"
      onClick={onBrowse}
      className={cn(
        'group flex w-full flex-col items-center justify-center rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center transition-[background-color,border-color] duration-200',
        'hover:border-fg-3 hover:bg-surface',
        active && 'border-fg bg-subtle',
        className,
      )}
    >
      <span
        className={cn(
          'flex size-12 items-center justify-center rounded-full bg-subtle text-fg-2 ring-1 ring-line ring-inset transition-all duration-200',
          'group-hover:bg-fg group-hover:text-canvas group-hover:ring-fg',
          active && 'scale-105 bg-fg text-canvas ring-fg',
        )}
      >
        <Upload size={21} strokeWidth={1.5} />
      </span>
      <span className="mt-5 text-[15px] font-medium text-fg">
        {finePointer ? 'Glissez-déposez vos partitions ici' : 'Choisissez vos partitions'}
      </span>
      <span className="mt-1 text-sm text-fg-2">
        {finePointer ? (
          <>
            ou <span className="font-medium text-fg underline decoration-line-strong underline-offset-4">parcourez vos fichiers</span>
          </>
        ) : (
          'Depuis vos fichiers ou votre photothèque'
        )}
      </span>
      <span className="mt-4 text-xs text-balance text-fg-3">
        PDF, PNG ou JPG · plusieurs fichiers à la fois · 100{'\u00a0'}Mo{'\u00a0'}max.
      </span>
    </button>
  )
}
