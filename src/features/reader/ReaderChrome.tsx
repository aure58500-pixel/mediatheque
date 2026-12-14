import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Gauge,
  Keyboard,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  Plus,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { AnimatePresence, m } from 'motion/react'
import type { FocusEvent, PointerEvent, ReactNode, Ref } from 'react'
import { IconButton } from '@/components/ui/Button'
import { Kbd } from '@/components/ui/Kbd'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/Popover'
import { Tooltip } from '@/components/ui/Tooltip'
import { FavoriteButton } from '@/features/scores/FavoriteButton'
import { cn } from '@/lib/cn'
import type { Score } from '@/lib/storage/types'
import { formatSpeed } from './speed'

const icon = { size: 18, strokeWidth: 1.5 }

export type ReaderPopover = 'display' | 'speed' | 'page'

/** Events used to keep the controls visible while they are hovered or focused with the keyboard. */
export interface PinHandlers {
  onPointerEnter: (event: PointerEvent) => void
  onPointerLeave: (event: PointerEvent) => void
  onFocusCapture: (event: FocusEvent) => void
  onBlurCapture: (event: FocusEvent) => void
}

interface TopBarProps {
  visible: boolean
  score: Score
  progressRef: Ref<HTMLDivElement>
  onBack: () => void
  fullscreen: { supported: boolean; active: boolean; toggle: () => void }
  onShowShortcuts: () => void
  popover: ReaderPopover | null
  onPopoverChange: (popover: ReaderPopover | null) => void
  displayPanel: ReactNode
  pin: PinHandlers
}

export function ReaderTopBar({
  visible,
  score,
  progressRef,
  onBack,
  fullscreen,
  onShowShortcuts,
  popover,
  onPopoverChange,
  displayPanel,
  pin,
}: TopBarProps) {
  return (
    <header
      {...pin}
      className={cn(
        'glass-strong pt-safe absolute inset-x-0 top-0 z-20 border-b border-line transition-[transform,opacity] duration-300 ease-out-soft',
        visible ? 'translate-y-0 opacity-100' : 'pointer-events-none -translate-y-full opacity-0',
      )}
    >
      <div className="flex h-14 items-center gap-2 px-2 sm:gap-3 sm:px-3">
        <IconButton label="Retour" onClick={onBack} tooltipSide="bottom" icon={<ChevronLeft size={22} strokeWidth={1.5} />} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[15px] leading-5 font-semibold tracking-[-0.01em]">{score.title}</h1>
          {score.artist && <p className="truncate text-[13px] leading-4 text-fg-2">{score.artist}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <FavoriteButton score={score} size={18} className="size-9" />
          <Popover open={popover === 'display'} onOpenChange={(open) => onPopoverChange(open ? 'display' : null)}>
            <Tooltip label="Affichage" side="bottom">
              <PopoverTrigger asChild>
                <IconButton label="Affichage" noTooltip icon={<SlidersHorizontal {...icon} />} />
              </PopoverTrigger>
            </Tooltip>
            <PopoverContent align="end" className="w-80">
              {displayPanel}
            </PopoverContent>
          </Popover>
          <IconButton
            label="Raccourcis clavier"
            shortcut="?"
            tooltipSide="bottom"
            onClick={onShowShortcuts}
            className="hidden can-hover:inline-flex"
            icon={<Keyboard {...icon} />}
          />
          {fullscreen.supported && (
            <IconButton
              label={fullscreen.active ? 'Quitter le plein écran' : 'Plein écran'}
              shortcut="F"
              tooltipSide="bottom"
              onClick={fullscreen.toggle}
              icon={fullscreen.active ? <Minimize2 {...icon} /> : <Maximize2 {...icon} />}
            />
          )}
        </div>
      </div>
      <div className="absolute inset-x-0 -bottom-px h-[2px] overflow-hidden" aria-hidden>
        <div ref={progressRef} className="h-full origin-left scale-x-0 bg-fg/70" />
      </div>
    </header>
  )
}

interface BottomBarProps {
  visible: boolean
  page: number
  pageCount: number
  onPreviousPage: () => void
  onNextPage: () => void
  zoom: number
  onZoomIn: () => void
  onZoomOut: () => void
  onZoomReset: () => void
  speed: number
  onSlower: () => void
  onFaster: () => void
  playing: boolean
  countdown: number | null
  onTogglePlay: () => void
  popover: ReaderPopover | null
  onPopoverChange: (popover: ReaderPopover | null) => void
  speedPanel: ReactNode
  pagePanel: ReactNode
  pin: PinHandlers
}

export function ReaderBottomBar({
  visible,
  page,
  pageCount,
  onPreviousPage,
  onNextPage,
  zoom,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  speed,
  onSlower,
  onFaster,
  playing,
  countdown,
  onTogglePlay,
  popover,
  onPopoverChange,
  speedPanel,
  pagePanel,
  pin,
}: BottomBarProps) {
  const counting = countdown !== null
  return (
    <div
      className={cn(
        'pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center px-3 pb-[max(1rem,env(safe-area-inset-bottom))] transition-[transform,opacity] duration-300 ease-out-soft',
        visible ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0',
      )}
    >
      <div
        {...pin}
        role="toolbar"
        aria-label="Commandes du lecteur"
        className={cn(
          'glass-strong flex h-14 items-center gap-0.5 rounded-full px-1.5 shadow-float ring-1 ring-line dark:ring-line-strong',
          visible && 'pointer-events-auto',
        )}
      >
        <IconButton label="Page précédente" disabled={page <= 0} onClick={onPreviousPage} className="rounded-full" icon={<ChevronUp {...icon} />} />
        <Popover open={popover === 'page'} onOpenChange={(open) => onPopoverChange(open ? 'page' : null)}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={`Page ${page + 1} sur ${pageCount}. Aller à une page`}
              className="h-9 min-w-[64px] rounded-full px-2.5 text-[13px] font-medium tabular transition-colors hover:bg-subtle data-[state=open]:bg-subtle"
            >
              {page + 1}
              <span className="text-fg-3"> / {pageCount}</span>
            </button>
          </PopoverTrigger>
          <PopoverContent side="top" className="w-64">
            {pagePanel}
          </PopoverContent>
        </Popover>
        <IconButton label="Page suivante" disabled={page >= pageCount - 1} onClick={onNextPage} className="rounded-full" icon={<ChevronDown {...icon} />} />

        <Divider className="max-sm:hidden" />

        <div className="flex items-center gap-0.5 max-sm:hidden">
          <IconButton label="Zoom arrière" shortcut="−" onClick={onZoomOut} className="rounded-full" icon={<ZoomOut {...icon} />} />
          <Tooltip label="Revenir à l’ajustement" shortcut="0">
            <button
              type="button"
              onClick={onZoomReset}
              aria-label={`Zoom ${Math.round(zoom * 100)} %. Revenir à l’ajustement`}
              className="h-9 min-w-[60px] rounded-full px-2 text-[13px] font-medium tabular transition-colors hover:bg-subtle"
            >
              {Math.round(zoom * 100)} %
            </button>
          </Tooltip>
          <IconButton label="Zoom avant" shortcut="+" onClick={onZoomIn} className="rounded-full" icon={<ZoomIn {...icon} />} />
        </div>

        <Divider />

        <IconButton label="Ralentir le défilement" shortcut="Maj ↓" onClick={onSlower} className="rounded-full" icon={<Minus {...icon} />} />
        <Popover open={popover === 'speed'} onOpenChange={(open) => onPopoverChange(open ? 'speed' : null)}>
          <Tooltip label="Vitesse du défilement">
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={`Vitesse ${formatSpeed(speed)}. Régler le défilement`}
                className="flex h-9 min-w-[56px] items-center justify-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium tabular transition-colors hover:bg-subtle data-[state=open]:bg-subtle"
              >
                <Gauge size={16} strokeWidth={1.5} className="text-fg-2" aria-hidden />
                {formatSpeed(speed)}
              </button>
            </PopoverTrigger>
          </Tooltip>
          <PopoverContent side="top" className="w-80">
            {speedPanel}
          </PopoverContent>
        </Popover>
        <IconButton label="Accélérer le défilement" shortcut="Maj ↑" onClick={onFaster} className="rounded-full" icon={<Plus {...icon} />} />

        <Tooltip label={playing || counting ? 'Pause' : 'Lancer le défilement'} shortcut="Espace">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={playing || counting ? 'Mettre en pause le défilement' : 'Lancer le défilement automatique'}
            aria-pressed={playing}
            className="ml-1 flex size-11 items-center justify-center rounded-full bg-fg text-canvas shadow-soft transition-transform duration-150 active:scale-95"
          >
            <AnimatePresence mode="wait" initial={false}>
              <m.span
                key={counting ? `count-${countdown}` : playing ? 'pause' : 'play'}
                initial={{ opacity: 0, scale: 0.7 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.7 }}
                transition={{ duration: 0.14 }}
                className="flex items-center justify-center text-[15px] font-semibold tabular"
              >
                {counting ? countdown : playing ? <Pause size={19} strokeWidth={1.75} fill="currentColor" /> : <Play size={19} strokeWidth={1.75} fill="currentColor" className="translate-x-px" />}
              </m.span>
            </AnimatePresence>
          </button>
        </Tooltip>
      </div>
    </div>
  )
}

function Divider({ className }: { className?: string }) {
  return <span aria-hidden className={cn('mx-1 h-5 w-px bg-line-strong', className)} />
}

export function CountdownOverlay({ value }: { value: number | null }) {
  return (
    <AnimatePresence>
      {value !== null && (
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center"
          aria-live="assertive"
        >
          <div className="glass-strong flex size-32 items-center justify-center rounded-full shadow-float ring-1 ring-line">
            <AnimatePresence mode="popLayout" initial={false}>
              <m.span
                key={value}
                initial={{ opacity: 0, scale: 1.3 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.7 }}
                transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                className="text-6xl font-semibold tracking-[-0.04em] tabular"
              >
                {value}
              </m.span>
            </AnimatePresence>
          </div>
        </m.div>
      )}
    </AnimatePresence>
  )
}

export function ResumeHint({
  page,
  onRestart,
  onDismiss,
}: {
  page: number | null
  onRestart: () => void
  onDismiss: () => void
}) {
  return (
    <AnimatePresence>
      {page !== null && (
        <m.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
          className="absolute inset-x-0 top-[calc(4.5rem+env(safe-area-inset-top))] z-20 flex justify-center px-4"
          role="status"
        >
          <div className="glass-strong flex items-center gap-1 rounded-full py-1 pr-1 pl-4 text-[13px] shadow-float ring-1 ring-line">
            <span className="text-fg-2">Reprise à la page {page + 1}</span>
            <button
              type="button"
              onClick={onRestart}
              className="ml-1 rounded-full px-3 py-1.5 font-medium text-fg transition-colors hover:bg-subtle"
            >
              Revenir au début
            </button>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Masquer"
              className="flex size-7 items-center justify-center rounded-full text-fg-3 transition-colors hover:bg-subtle hover:text-fg"
            >
              <span aria-hidden className="text-base leading-none">×</span>
            </button>
          </div>
        </m.div>
      )}
    </AnimatePresence>
  )
}

const ARROWS: Record<string, { icon: typeof ArrowUp; label: string }> = {
  '↑': { icon: ArrowUp, label: 'Flèche haut' },
  '↓': { icon: ArrowDown, label: 'Flèche bas' },
  '←': { icon: ArrowLeft, label: 'Flèche gauche' },
  '→': { icon: ArrowRight, label: 'Flèche droite' },
}

/** Renders a key, drawing arrow keys as icons so they look identical everywhere. */
function KeyLabel({ name }: { name: string }) {
  const parts = name.split(' ')
  return (
    <>
      {parts.map((part, index) => {
        const arrow = ARROWS[part]
        if (!arrow) return <span key={index}>{part}</span>
        const Icon = arrow.icon
        return <Icon key={index} size={12} strokeWidth={2} aria-label={arrow.label} />
      })}
    </>
  )
}

export function ShortcutKeys({ keys }: { keys: string[][] }) {
  return (
    <span className="flex flex-wrap items-center justify-end gap-1.5">
      {keys.map((combo, index) => (
        <span key={index} className="inline-flex items-center gap-1">
          {index > 0 && <span className="mr-0.5 text-xs text-fg-3">ou</span>}
          {combo.map((key) => (
            <Kbd key={key} className="h-6 min-w-6 gap-1 px-1.5 text-xs text-fg-2">
              <KeyLabel name={key} />
            </Kbd>
          ))}
        </span>
      ))}
    </span>
  )
}
