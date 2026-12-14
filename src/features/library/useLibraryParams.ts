import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { isSortKey, type ScoreFilters } from '@/features/scores/filters'
import { useSettings } from '@/lib/settings/hooks'
import type { SortKey } from '@/lib/settings/store'
import type { ScoreKind } from '@/lib/storage/types'

/**
 * Library state lives in the URL (?q=…&collection=…&favoris=1&type=pdf&tri=title)
 * so that views can be bookmarked, shared between pages and restored with “back”.
 */
export function useLibraryParams() {
  const [params, setParams] = useSearchParams()
  const defaultSort = useSettings((settings) => settings.librarySort)

  const filters = useMemo<ScoreFilters>(() => {
    const type = params.get('type')
    return {
      query: params.get('q') ?? '',
      collectionId: params.get('collection'),
      favoritesOnly: params.get('favoris') === '1',
      kind: type === 'pdf' || type === 'image' ? (type as ScoreKind) : null,
    }
  }, [params])

  const sortParam = params.get('tri')
  const sort: SortKey = isSortKey(sortParam) ? sortParam : defaultSort

  const update = useCallback(
    (changes: Record<string, string | null>) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current)
          for (const [key, value] of Object.entries(changes)) {
            if (value === null || value === '') next.delete(key)
            else next.set(key, value)
          }
          return next
        },
        { replace: true, preventScrollReset: true },
      )
    },
    [setParams],
  )

  return {
    filters,
    sort,
    setQuery: useCallback((query: string) => update({ q: query }), [update]),
    setCollection: useCallback((id: string | null) => update({ collection: id }), [update]),
    setFavoritesOnly: useCallback((value: boolean) => update({ favoris: value ? '1' : null }), [update]),
    setKind: useCallback((kind: ScoreKind | null) => update({ type: kind }), [update]),
    clearSortParam: useCallback(() => update({ tri: null }), [update]),
    resetFilters: useCallback(() => update({ q: null, collection: null, favoris: null, type: null }), [update]),
  }
}
