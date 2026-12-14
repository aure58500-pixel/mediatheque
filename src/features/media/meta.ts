import { formatClock, formatPages, formatRuntime } from '@/lib/format'
import type { MediaItem } from '@/lib/media/types'

export const SHAPE_CLASS = {
  poster: 'aspect-[2/3]',
  square: 'aspect-square',
  page: 'aspect-[3/4]',
  landscape: 'aspect-video',
} as const

export type Shape = keyof typeof SHAPE_CLASS

export function progressFraction(item: MediaItem): number | null {
  const progress = item.progress
  if (!progress || progress.completed || !progress.duration) return null
  return Math.min(1, Math.max(0, progress.position / progress.duration))
}

/** Second line of a card: who, when, how long. */
export function mediaMeta(item: MediaItem): string {
  const who = item.subtitle ?? item.artist ?? item.author
  switch (item.kind) {
    case 'movie':
      return [item.year, item.duration ? formatRuntime(item.duration) : null].filter(Boolean).join(' · ')
    case 'episode':
      return [item.season ? `S${String(item.season).padStart(2, '0')}E${String(item.episode ?? 0).padStart(2, '0')}` : null, item.duration ? formatRuntime(item.duration) : null]
        .filter(Boolean)
        .join(' · ')
    case 'music':
      return [who, item.album].filter(Boolean).join(' · ')
    case 'audiobook':
      return [who, item.duration ? formatRuntime(item.duration) : null].filter(Boolean).join(' · ')
    case 'ebook':
    case 'document':
    case 'score':
      return [who, item.pageCount && item.file.format === 'pdf' ? formatPages(item.pageCount) : item.file.format === 'epub' ? 'EPUB' : null].filter(Boolean).join(' · ')
    case 'video':
      return item.duration ? formatClock(item.duration) : ''
    case 'photo':
      return item.takenAt ? new Date(item.takenAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : ''
  }
}
