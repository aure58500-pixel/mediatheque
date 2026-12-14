import { useCallback } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { downloadOriginal } from '@/lib/cloud/files'
import type { MediaItem } from '@/lib/media/types'
import { FORMATS } from '@/shared/formats'
import { usePlayer } from '@/features/player/context'

/** Formats the document viewer can display (others are downloaded). */
export function isViewable(item: MediaItem): boolean {
  const format = item.file.format
  return format === 'pdf' || format === 'epub' || format === 'text' || FORMATS[format].family === 'image'
}

/** Page of a media (details or player). */
export function mediaHref(item: MediaItem): string | null {
  switch (item.kind) {
    case 'movie':
      return `/films/${item.id}`
    case 'episode':
      return item.seriesId ? `/series/${item.seriesId}` : `/lecture/${item.id}`
    case 'video':
      return `/lecture/${item.id}`
    case 'audiobook':
      return `/livres-audio/${item.id}`
    case 'score':
      return `/partition/${item.id}`
    case 'ebook':
      return `/lire/${item.id}`
    case 'document':
      return isViewable(item) ? `/lire/${item.id}` : null
    case 'photo':
      return `/photos?photo=${item.id}`
    case 'music':
      return null
  }
}

/** Opens a media the way its category expects: player, reader, viewer or download. */
export function useOpenMedia() {
  const navigate = useNavigate()
  const player = usePlayer()

  return useCallback(
    (item: MediaItem, options: { queue?: MediaItem[]; play?: boolean } = {}) => {
      if (item.kind === 'music') {
        const queue = options.queue ?? [item]
        player.play(queue, Math.max(0, queue.findIndex((entry) => entry.id === item.id)))
        return
      }
      if (item.kind === 'audiobook' && options.play) {
        player.play([item])
        return
      }
      if ((item.kind === 'episode' || item.kind === 'movie') && options.play) {
        navigate(`/lecture/${item.id}`)
        return
      }
      const href = mediaHref(item)
      if (href) {
        navigate(href)
        return
      }
      void downloadOriginal(item.id).catch(() => toast.error('Téléchargement impossible pour le moment.'))
    },
    [navigate, player],
  )
}
