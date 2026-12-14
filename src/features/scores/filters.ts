import { collator } from '@/lib/format'
import type { SortKey } from '@/lib/settings/store'
import type { Score, ScoreKind } from '@/lib/storage/types'
import { matchesQuery } from '@/lib/text'

export interface ScoreFilters {
  query: string
  collectionId: string | null
  favoritesOnly: boolean
  kind: ScoreKind | null
}

export const EMPTY_FILTERS: ScoreFilters = { query: '', collectionId: null, favoritesOnly: false, kind: null }

export const SORT_OPTIONS: readonly { value: SortKey; label: string }[] = [
  { value: 'added', label: 'Ajoutées récemment' },
  { value: 'opened', label: 'Consultées récemment' },
  { value: 'title', label: 'Titre, de A à Z' },
  { value: 'artist', label: 'Artiste, de A à Z' },
  { value: 'pages', label: 'Nombre de pages' },
]

export function filterScores(scores: readonly Score[], filters: ScoreFilters): Score[] {
  return scores.filter(
    (score) =>
      (!filters.collectionId || score.collectionIds.includes(filters.collectionId)) &&
      (!filters.favoritesOnly || score.favoritedAt !== null) &&
      (!filters.kind || score.kind === filters.kind) &&
      matchesQuery(filters.query, [score.title, score.artist, score.file.name]),
  )
}

const byTitle = (a: Score, b: Score) => collator.compare(a.title, b.title)

export function sortScores(scores: readonly Score[], key: SortKey): Score[] {
  const list = [...scores]
  switch (key) {
    case 'added':
      return list.sort((a, b) => b.createdAt - a.createdAt)
    case 'opened':
      return list.sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0) || b.createdAt - a.createdAt)
    case 'title':
      return list.sort(byTitle)
    case 'artist':
      return list.sort((a, b) => {
        if (!a.artist !== !b.artist) return a.artist ? -1 : 1
        return collator.compare(a.artist, b.artist) || byTitle(a, b)
      })
    case 'pages':
      return list.sort((a, b) => a.pageCount - b.pageCount || byTitle(a, b))
  }
}

export function isSortKey(value: string | null): value is SortKey {
  return SORT_OPTIONS.some((option) => option.value === value)
}

/** Reading progress between 0 and 1, or null if the score was never opened. */
export function readingProgress(score: Score): number | null {
  if (!score.reading || score.pageCount === 0) return null
  const position = score.reading.page + Math.min(1, Math.max(0, score.reading.offset))
  return Math.min(1, Math.max(0, position / score.pageCount))
}
