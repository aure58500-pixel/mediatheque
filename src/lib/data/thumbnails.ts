import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'
import { useStorage } from '@/lib/storage/context'
import { queryKeys } from './queryClient'

/**
 * Object URLs shared by every component displaying the same Blob, released
 * shortly after the last one unmounts (the grace period also covers React's
 * development double mounting).
 */
const urls = new Map<Blob, { url: string; users: number; timer: number }>()
const RELEASE_DELAY = 2000

function scheduleRelease(blob: Blob) {
  const entry = urls.get(blob)
  if (!entry) return
  window.clearTimeout(entry.timer)
  entry.timer = window.setTimeout(() => {
    if (entry.users > 0) return
    URL.revokeObjectURL(entry.url)
    urls.delete(blob)
  }, RELEASE_DELAY)
}

function urlFor(blob: Blob): string {
  let entry = urls.get(blob)
  if (!entry) {
    entry = { url: URL.createObjectURL(blob), users: 0, timer: 0 }
    urls.set(blob, entry)
    // Released automatically if no component ends up using it.
    scheduleRelease(blob)
  }
  return entry.url
}

export function useObjectUrl(blob: Blob | null | undefined): string | null {
  const url = useMemo(() => (blob ? urlFor(blob) : null), [blob])
  useEffect(() => {
    if (!blob) return
    urlFor(blob)
    const entry = urls.get(blob)!
    entry.users += 1
    window.clearTimeout(entry.timer)
    return () => {
      entry.users -= 1
      if (entry.users <= 0) scheduleRelease(blob)
    }
  }, [blob])
  return url
}

export function useThumbnailUrl(scoreId: string, enabled = true): string | null {
  const storage = useStorage()
  const { data } = useQuery({
    queryKey: queryKeys.thumbnail(scoreId),
    queryFn: () => storage.getThumbnail(scoreId),
    enabled,
    gcTime: 10 * 60 * 1000,
  })
  return useObjectUrl(data)
}
