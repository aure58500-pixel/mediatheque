/** Selectors and actions on the cloud library, for the media pages. */
import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { toast } from 'sonner'
import { describeApiError } from '@/lib/cloud/api'
import { getThumbnail } from '@/lib/cloud/files'
import { useCloud, useLibrary } from '@/lib/cloud/context'
import { useObjectUrl } from '@/lib/data/thumbnails'
import { collator } from '@/lib/format'
import type { MediaKind } from '@/shared/kinds'
import type { MediaItem, MediaPatch, MediaProgress } from './types'

export const isLive = (item: MediaItem) => item.status === 'ready' && item.deletedAt === null

/** Ready, non-deleted media, optionally of one or several kinds. */
export function useLiveMedia(kinds?: MediaKind | readonly MediaKind[]): MediaItem[] {
  const { media } = useLibrary()
  const key: string = typeof kinds === 'string' ? kinds : kinds ? kinds.join(',') : ''
  return useMemo(() => {
    const wanted = key ? new Set(key.split(',')) : null
    return media.filter((item) => isLive(item) && (!wanted || wanted.has(item.kind)))
  }, [media, key])
}

export function useMediaItem(id: string | undefined): MediaItem | null {
  const { byId } = useLibrary()
  return (id && byId.get(id)) || null
}

/** Items started and not finished, most recent first (home page “Reprendre”). */
export function useContinueItems(limit = 20): MediaItem[] {
  const items = useLiveMedia()
  return useMemo(
    () =>
      items
        .filter((item) => item.progress && !item.progress.completed && item.progress.position > 0 && item.kind !== 'music')
        .sort((a, b) => (b.progress?.updatedAt ?? 0) - (a.progress?.updatedAt ?? 0))
        .slice(0, limit),
    [items, limit],
  )
}

export function useRecentlyAdded(kinds?: MediaKind | readonly MediaKind[], limit = 20): MediaItem[] {
  const items = useLiveMedia(kinds)
  return useMemo(() => [...items].sort((a, b) => b.createdAt - a.createdAt).slice(0, limit), [items, limit])
}

export function useTrash(): MediaItem[] {
  const { media } = useLibrary()
  return useMemo(
    () => media.filter((item) => item.status === 'ready' && item.deletedAt !== null).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0)),
    [media],
  )
}

export function sortByTitle(items: MediaItem[]): MediaItem[] {
  return [...items].sort((a, b) => collator.compare(a.title, b.title))
}

/** Thumbnail object URL (device cache first). */
export function useMediaThumbnail(item: Pick<MediaItem, 'thumbnailPath' | 'createdAt'> | null | undefined, enabled = true): string | null {
  const path = item?.thumbnailPath ?? null
  const version = item?.createdAt ?? 0
  const { data } = useQuery({
    queryKey: ['cloud-thumbnail', path, version],
    queryFn: () => getThumbnail(path, version),
    enabled: enabled && Boolean(path),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 10 * 60 * 1000,
  })
  return useObjectUrl(data)
}

/** Every action shows its own feedback; errors restore the previous state. */
export function useMediaActions() {
  const { repo } = useCloud()

  const update = useCallback(
    async (id: string, patch: MediaPatch, message?: string) => {
      try {
        await repo.updateMedia(id, patch)
        if (message) toast.success(message)
      } catch (error) {
        toast.error(describeApiError(error))
      }
    },
    [repo],
  )

  const toggleFavorite = useCallback(
    (item: MediaItem) => update(item.id, { favoritedAt: item.favoritedAt ? null : Date.now() }),
    [update],
  )

  const toggleWatchlist = useCallback(
    (item: MediaItem) => update(item.id, { watchlistAt: item.watchlistAt ? null : Date.now() }),
    [update],
  )

  const trash = useCallback(
    async (items: MediaItem[]) => {
      if (items.length === 0) return
      try {
        await repo.trash(items.map((item) => item.id))
        toast.success(items.length === 1 ? `« ${items[0].title} » est dans la corbeille` : `${items.length} éléments dans la corbeille`, {
          action: { label: 'Annuler', onClick: () => void repo.restore(items.map((item) => item.id)) },
        })
      } catch (error) {
        toast.error(describeApiError(error))
      }
    },
    [repo],
  )

  const restore = useCallback(
    async (items: MediaItem[]) => {
      try {
        await repo.restore(items.map((item) => item.id))
        toast.success(items.length === 1 ? `« ${items[0].title} » est restauré` : `${items.length} éléments restaurés`)
      } catch (error) {
        toast.error(describeApiError(error))
      }
    },
    [repo],
  )

  const purge = useCallback(
    async (items: MediaItem[]) => {
      try {
        const { purged } = await repo.purge(items.map((item) => item.id))
        toast.success(purged === 1 ? 'Supprimé définitivement' : `${purged} éléments supprimés définitivement`)
      } catch (error) {
        toast.error(describeApiError(error))
      }
    },
    [repo],
  )

  return { update, toggleFavorite, toggleWatchlist, trash, restore, purge }
}

/**
 * Saves a playback / reading position: at most every 15 s while playing, and
 * immediately when asked (pause, end, leaving the page). Each save is one
 * Firestore write, so positions are never written continuously.
 */
export function useProgressSaver(id: string | undefined) {
  const { repo } = useCloud()
  const last = useRef(0)
  const pending = useRef<MediaProgress | null>(null)

  const flush = useCallback(() => {
    if (!id || !pending.current) return
    const progress = pending.current
    pending.current = null
    last.current = Date.now()
    void repo.updateMedia(id, { progress, lastOpenedAt: Date.now() }).catch(() => undefined)
  }, [id, repo])

  const save = useCallback(
    (progress: Omit<MediaProgress, 'updatedAt'>, immediate = false) => {
      pending.current = { ...progress, updatedAt: Date.now() }
      if (immediate || Date.now() - last.current > 15_000) flush()
    },
    [flush],
  )

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [flush])

  return { save, flush }
}
