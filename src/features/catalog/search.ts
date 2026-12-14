import { collator } from '@/lib/format'
import type { MediaItem } from '@/lib/media/types'

export const searchFields = (item: MediaItem): string[] =>
  [item.title, item.subtitle, item.artist, item.album, item.albumArtist, item.author, item.narrator, item.file.name, ...(item.genres ?? []), ...(item.tags ?? [])].filter(
    (value): value is string => Boolean(value),
  )

export type SortKey = 'added' | 'title' | 'year' | 'opened'

export const SORT_LABELS: Record<SortKey, string> = {
  added: 'Ajoutés récemment',
  title: 'Titre (A–Z)',
  year: 'Année',
  opened: 'Ouverts récemment',
}

export function sortMedia(items: MediaItem[], sort: SortKey): MediaItem[] {
  const sorted = [...items]
  if (sort === 'title') sorted.sort((a, b) => collator.compare(a.title, b.title))
  else if (sort === 'year') sorted.sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || collator.compare(a.title, b.title))
  else if (sort === 'opened') sorted.sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))
  else sorted.sort((a, b) => b.createdAt - a.createdAt)
  return sorted
}
