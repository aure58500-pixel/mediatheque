import { createContext, use } from 'react'
import type { MediaItem } from '@/lib/media/types'

export type RepeatMode = 'off' | 'all' | 'one'
export type SleepTimer = { kind: 'time'; endsAt: number } | { kind: 'chapter' } | null

export interface PlayerState {
  queue: string[]
  /** Index in `order` (the play order, shuffled or not). */
  position: number
  order: number[]
  playing: boolean
  loading: boolean
  currentTime: number
  duration: number
  buffered: number
  volume: number
  muted: boolean
  shuffle: boolean
  repeat: RepeatMode
  rate: number
  sleep: SleepTimer
  expanded: boolean
  /** Incremented on every track request, so asking again for the current track reloads it. */
  request: number
}

export interface PlayerContextValue extends PlayerState {
  current: MediaItem | null
  play: (items: MediaItem[], startIndex?: number, options?: { shuffle?: boolean; startAt?: number }) => void
  toggle: () => void
  pause: () => void
  next: () => void
  previous: () => void
  seek: (seconds: number) => void
  skip: (seconds: number) => void
  setVolume: (volume: number) => void
  toggleMute: () => void
  toggleShuffle: () => void
  cycleRepeat: () => void
  setRate: (rate: number) => void
  setSleep: (timer: SleepTimer) => void
  addToQueue: (items: MediaItem[], playNext?: boolean) => void
  removeFromQueue: (orderIndex: number) => void
  jumpTo: (orderIndex: number) => void
  stop: () => void
  setExpanded: (expanded: boolean) => void
}

export const PlayerContext = createContext<PlayerContextValue | null>(null)

export function usePlayer(): PlayerContextValue {
  const value = use(PlayerContext)
  if (!value) throw new Error('usePlayer doit être utilisé dans <PlayerProvider>.')
  return value
}
