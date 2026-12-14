import { useMemo } from 'react'
import { collator } from '@/lib/format'
import { useLiveMedia } from '@/lib/media/hooks'
import type { MediaItem } from '@/lib/media/types'

export interface Album {
  key: string
  title: string
  artist: string
  year: number | null
  tracks: MediaItem[]
}

const UNKNOWN_ARTIST = 'Artiste inconnu'
const UNKNOWN_ALBUM = 'Sans album'

export const artistOf = (track: MediaItem) => track.albumArtist || track.artist || track.subtitle || UNKNOWN_ARTIST

export const byTrackOrder = (a: MediaItem, b: MediaItem) =>
  (a.discNumber ?? 1) - (b.discNumber ?? 1) || (a.trackNumber ?? 999) - (b.trackNumber ?? 999) || collator.compare(a.title, b.title)

export function albumKey(track: MediaItem) {
  return encodeURIComponent(`${artistOf(track)}::${track.album || UNKNOWN_ALBUM}`)
}

/** Albums and artists derived from the tags of the tracks (no extra document to store). */
export function useMusic() {
  const tracks = useLiveMedia('music')
  return useMemo(() => {
    const albums = new Map<string, Album>()
    for (const track of tracks) {
      const key = albumKey(track)
      const album = albums.get(key) ?? { key, title: track.album || UNKNOWN_ALBUM, artist: artistOf(track), year: track.year ?? null, tracks: [] }
      album.tracks.push(track)
      albums.set(key, album)
    }
    for (const album of albums.values()) album.tracks.sort(byTrackOrder)
    const artists = new Map<string, MediaItem[]>()
    for (const track of tracks) artists.set(artistOf(track), [...(artists.get(artistOf(track)) ?? []), track])
    return {
      tracks: [...tracks].sort((a, b) => collator.compare(artistOf(a), artistOf(b)) || collator.compare(a.album ?? '', b.album ?? '') || byTrackOrder(a, b)),
      albums: [...albums.values()].sort((a, b) => collator.compare(a.artist, b.artist) || (a.year ?? 0) - (b.year ?? 0)),
      artists: [...artists.entries()].sort((a, b) => collator.compare(a[0], b[0])),
    }
  }, [tracks])
}
