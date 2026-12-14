import {
  ChevronDown,
  ListMusic,
  Moon,
  Pause,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { AnimatePresence, m } from 'motion/react'
import { useState } from 'react'
import { IconButton } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Feedback'
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@/components/ui/Menu'
import { Slider } from '@/components/ui/Slider'
import { cn } from '@/lib/cn'
import { useLibrary } from '@/lib/cloud/context'
import { formatClock } from '@/lib/format'
import { KINDS } from '@/lib/media/kinds'
import { useMediaThumbnail } from '@/lib/media/hooks'
import type { MediaItem } from '@/lib/media/types'
import { usePlayer } from './context'

function Cover({ item, className }: { item: MediaItem; className?: string }) {
  const url = useMediaThumbnail(item)
  const Icon = KINDS[item.kind].icon
  return (
    <div className={cn('relative overflow-hidden bg-subtle ring-1 ring-black/[0.06] dark:ring-white/[0.06]', className)}>
      {url ? (
        <img src={url} alt="" className="absolute inset-0 h-full w-full object-cover" draggable={false} />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center text-fg-3">
          <Icon size={22} strokeWidth={1.25} />
        </div>
      )}
    </div>
  )
}

const RATES = [0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3]

function currentChapter(item: MediaItem, time: number) {
  const chapters = item.chapters ?? []
  let index = -1
  for (let i = 0; i < chapters.length; i++) if (chapters[i].start <= time + 0.5) index = i
  return { chapters, index }
}

function Scrubber({ compact }: { compact?: boolean }) {
  const player = usePlayer()
  const [dragging, setDragging] = useState<number | null>(null)
  const duration = player.duration || player.current?.duration || 0
  const value = dragging ?? player.currentTime
  return (
    <div className={cn('flex items-center gap-3', compact && 'gap-2')}>
      <span className="w-12 shrink-0 text-right text-xs text-fg-3 tabular">{formatClock(value)}</span>
      <Slider
        min={0}
        max={Math.max(1, duration)}
        step={1}
        value={Math.min(value, duration || value)}
        onValueChange={(next) => setDragging(next)}
        onValueCommit={([next]) => {
          player.seek(next)
          setDragging(null)
        }}
        label="Position de lecture"
        valueText={`${formatClock(value)} sur ${formatClock(duration)}`}
        className="flex-1"
      />
      <span className="w-12 shrink-0 text-xs text-fg-3 tabular">-{formatClock(Math.max(0, duration - value))}</span>
    </div>
  )
}

function SleepMenu() {
  const player = usePlayer()
  const active = player.sleep !== null
  return (
    <Menu>
      <MenuTrigger asChild>
        <IconButton
          label={active ? 'Minuteur de sommeil actif' : 'Minuteur de sommeil'}
          icon={<Moon size={18} strokeWidth={1.5} className={cn(active && 'fill-current')} />}
        />
      </MenuTrigger>
      <MenuContent align="center">
        <MenuLabel>Arrêter la lecture</MenuLabel>
        {[5, 15, 30, 45, 60, 90].map((minutes) => (
          <MenuItem key={minutes} onSelect={() => player.setSleep({ kind: 'time', endsAt: Date.now() + minutes * 60_000 })}>
            Dans {minutes} min
          </MenuItem>
        ))}
        <MenuItem onSelect={() => player.setSleep({ kind: 'chapter' })}>À la fin du chapitre</MenuItem>
        {active && <MenuItem onSelect={() => player.setSleep(null)}>Désactiver le minuteur</MenuItem>}
      </MenuContent>
    </Menu>
  )
}

function RateMenu() {
  const player = usePlayer()
  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          aria-label={`Vitesse ${player.rate.toLocaleString('fr-FR')}×. Changer la vitesse`}
          className="h-9 min-w-12 rounded-full px-2.5 text-[13px] font-semibold tabular text-fg-2 transition-colors hover:bg-subtle hover:text-fg"
        >
          {player.rate.toLocaleString('fr-FR')}×
        </button>
      </MenuTrigger>
      <MenuContent align="center">
        <MenuLabel>Vitesse de lecture</MenuLabel>
        {RATES.map((rate) => (
          <MenuItem key={rate} onSelect={() => player.setRate(rate)} className={cn(rate === player.rate && 'font-semibold')}>
            {rate.toLocaleString('fr-FR')}×
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  )
}

function NowPlaying() {
  const player = usePlayer()
  const { byId } = useLibrary()
  const item = player.current
  const [showQueue, setShowQueue] = useState(false)
  if (!item) return null
  const audiobook = item.kind === 'audiobook'
  const { chapters, index } = currentChapter(item, player.currentTime)
  const artist = item.artist ?? item.author ?? item.subtitle

  return (
    <m.div
      role="dialog"
      aria-label="Lecture en cours"
      initial={{ y: '100%' }}
      animate={{ y: 0 }}
      exit={{ y: '100%' }}
      transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      className="fixed inset-0 z-[70] flex flex-col bg-canvas pt-safe"
    >
      <header className="flex h-14 shrink-0 items-center justify-between px-3">
        <IconButton label="Réduire le lecteur" onClick={() => player.setExpanded(false)} icon={<ChevronDown size={22} strokeWidth={1.5} />} />
        <p className="text-[13px] font-medium text-fg-2">{audiobook ? 'Livre audio' : 'Lecture en cours'}</p>
        <IconButton
          label={showQueue ? (audiobook ? 'Masquer les chapitres' : 'Masquer la file d’attente') : audiobook ? 'Chapitres' : 'File d’attente'}
          onClick={() => setShowQueue((value) => !value)}
          icon={<ListMusic size={20} strokeWidth={1.5} />}
          className={cn(showQueue && 'bg-subtle text-fg')}
        />
      </header>
      <div className="mx-auto flex w-full max-w-5xl min-h-0 flex-1 flex-col gap-8 px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:flex-row md:items-center md:gap-14">
        <div className={cn('flex min-h-0 flex-1 flex-col justify-center', showQueue && 'max-md:hidden')}>
          <Cover item={item} className="mx-auto aspect-square w-full max-w-[min(420px,70vw,52dvh)] rounded-2xl shadow-float" />
          <div className="mx-auto mt-8 w-full max-w-[min(520px,90vw)]">
            <h2 className="truncate text-xl font-semibold tracking-[-0.02em]">{item.title}</h2>
            <p className="mt-1 truncate text-[15px] text-fg-2">
              {[artist, audiobook && index >= 0 ? chapters[index].title : item.album].filter(Boolean).join(' · ') || '\u00a0'}
            </p>
            <div className="mt-6">
              <Scrubber />
            </div>
            <div className="mt-5 flex items-center justify-between">
              {audiobook ? <RateMenu /> : (
                <IconButton
                  label={player.shuffle ? 'Désactiver la lecture aléatoire' : 'Lecture aléatoire'}
                  onClick={player.toggleShuffle}
                  aria-pressed={player.shuffle}
                  icon={<Shuffle size={18} strokeWidth={1.75} />}
                  className={cn(player.shuffle && 'text-fg')}
                />
              )}
              <div className="flex items-center gap-2">
                {audiobook ? (
                  <IconButton label="Reculer de 15 secondes" size="lg" onClick={() => player.skip(-15)} icon={<RotateCcw size={22} strokeWidth={1.5} />} />
                ) : (
                  <IconButton label="Précédent" size="lg" onClick={player.previous} icon={<SkipBack size={22} strokeWidth={1.5} className="fill-current" />} />
                )}
                <button
                  type="button"
                  onClick={player.toggle}
                  aria-label={player.playing ? 'Pause' : 'Lecture'}
                  className="flex size-16 items-center justify-center rounded-full bg-fg text-canvas shadow-soft transition-transform active:scale-95"
                >
                  {player.loading ? <Spinner size={22} /> : player.playing ? <Pause size={26} className="fill-current" /> : <Play size={26} className="translate-x-0.5 fill-current" />}
                </button>
                {audiobook ? (
                  <IconButton label="Avancer de 30 secondes" size="lg" onClick={() => player.skip(30)} icon={<RotateCw size={22} strokeWidth={1.5} />} />
                ) : (
                  <IconButton label="Suivant" size="lg" onClick={player.next} icon={<SkipForward size={22} strokeWidth={1.5} className="fill-current" />} />
                )}
              </div>
              {audiobook ? <SleepMenu /> : (
                <IconButton
                  label={player.repeat === 'off' ? 'Répéter' : player.repeat === 'all' ? 'Répéter le morceau' : 'Ne plus répéter'}
                  onClick={player.cycleRepeat}
                  icon={player.repeat === 'one' ? <Repeat1 size={18} strokeWidth={1.75} /> : <Repeat size={18} strokeWidth={1.75} />}
                  className={cn(player.repeat !== 'off' && 'text-fg')}
                />
              )}
            </div>
            <div className="mt-5 hidden items-center gap-3 md:flex">
              <IconButton
                label={player.muted ? 'Réactiver le son' : 'Couper le son'}
                size="sm"
                onClick={player.toggleMute}
                icon={player.muted || player.volume === 0 ? <VolumeX size={16} strokeWidth={1.5} /> : <Volume2 size={16} strokeWidth={1.5} />}
              />
              <Slider
                min={0}
                max={1}
                step={0.01}
                value={player.muted ? 0 : player.volume}
                onValueChange={(volume) => player.setVolume(volume)}
                label="Volume"
                valueText={`${Math.round((player.muted ? 0 : player.volume) * 100)} %`}
                className="max-w-48"
              />
            </div>
          </div>
        </div>
        {showQueue && (
          <aside className="min-h-0 flex-1 overflow-y-auto md:max-w-sm" aria-label={audiobook ? 'Chapitres' : 'File d’attente'}>
            <h3 className="mb-3 text-[15px] font-semibold">{audiobook ? 'Chapitres' : 'File d’attente'}</h3>
            {audiobook ? (
              chapters.length ? (
                <ol className="space-y-0.5">
                  {chapters.map((chapter, chapterIndex) => (
                    <li key={`${chapter.start}-${chapterIndex}`}>
                      <button
                        type="button"
                        onClick={() => player.seek(chapter.start)}
                        className={cn('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-subtle', chapterIndex === index && 'bg-subtle font-medium')}
                      >
                        <span className="min-w-0 flex-1 truncate">{chapter.title}</span>
                        <span className="text-xs text-fg-3 tabular">{formatClock(chapter.start)}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-fg-2">Ce fichier ne contient pas de chapitres.</p>
              )
            ) : (
              <ol className="space-y-0.5">
                {player.order.map((queueIndex, orderIndex) => {
                  const entry = byId.get(player.queue[queueIndex])
                  if (!entry) return null
                  return (
                    <li key={`${entry.id}-${orderIndex}`} className="group flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => player.jumpTo(orderIndex)}
                        className={cn('flex min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-subtle', orderIndex === player.position && 'bg-subtle')}
                      >
                        <span className="min-w-0 flex-1">
                          <span className={cn('block truncate text-sm', orderIndex === player.position && 'font-semibold')}>{entry.title}</span>
                          <span className="block truncate text-xs text-fg-3">{entry.artist ?? entry.subtitle ?? ''}</span>
                        </span>
                      </button>
                      {orderIndex !== player.position && (
                        <IconButton label="Retirer de la file" size="sm" onClick={() => player.removeFromQueue(orderIndex)} icon={<X size={14} strokeWidth={1.75} />} className="can-hover:opacity-0 can-hover:group-hover:opacity-100" />
                      )}
                    </li>
                  )
                })}
              </ol>
            )}
          </aside>
        )}
      </div>
    </m.div>
  )
}

/** Persistent mini player above the content (and above the tab bar on phones). */
export function MiniPlayer() {
  const player = usePlayer()
  const item = player.current
  const progress = player.duration ? player.currentTime / player.duration : 0

  return (
    <>
      <AnimatePresence>
        {item && !player.expanded && (
          <m.div
            initial={{ y: 24, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 24, opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="glass-strong fixed inset-x-2 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 overflow-hidden rounded-2xl shadow-float ring-1 ring-line md:inset-x-auto md:right-5 md:bottom-5 md:left-[calc(72px+1.25rem)] lg:left-[calc(248px+1.25rem)]"
          >
            <div className="flex items-center gap-3 p-2 pr-3">
              <button type="button" onClick={() => player.setExpanded(true)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label="Ouvrir le lecteur">
                <Cover item={item} className="size-11 shrink-0 rounded-lg" />
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-medium">{item.title}</span>
                  <span className="block truncate text-xs text-fg-2">{item.artist ?? item.author ?? item.subtitle ?? KINDS[item.kind].singular}</span>
                </span>
              </button>
              <div className="hidden min-w-0 flex-[1.4] md:block">
                <Scrubber compact />
              </div>
              {item.kind === 'audiobook' && (
                <IconButton label="Reculer de 15 secondes" onClick={() => player.skip(-15)} icon={<RotateCcw size={18} strokeWidth={1.5} />} className="max-sm:hidden" />
              )}
              <IconButton
                label={player.playing ? 'Pause' : 'Lecture'}
                onClick={player.toggle}
                icon={player.loading ? <Spinner size={16} /> : player.playing ? <Pause size={18} className="fill-current" /> : <Play size={18} className="fill-current" />}
              />
              {item.kind !== 'audiobook' && <IconButton label="Suivant" onClick={player.next} icon={<SkipForward size={18} className="fill-current" />} />}
              <IconButton label="Arrêter la lecture" onClick={player.stop} icon={<X size={17} strokeWidth={1.5} />} className="max-sm:hidden" />
            </div>
            <div className="absolute inset-x-0 bottom-0 h-0.5 bg-line md:hidden" aria-hidden>
              <div className="h-full bg-fg" style={{ width: `${progress * 100}%` }} />
            </div>
          </m.div>
        )}
      </AnimatePresence>
      <AnimatePresence>{player.expanded && item && <NowPlaying />}</AnimatePresence>
    </>
  )
}
