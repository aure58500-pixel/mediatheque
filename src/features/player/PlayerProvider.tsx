/**
 * Global audio engine for music and audiobooks. One <audio> element lives for
 * the whole session, so playback continues while browsing (and in the
 * background when the browser allows it). Controls are also exposed to the
 * operating system through the Media Session API (lock screen, headphones,
 * keyboard media keys).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { getSignedUrl, getThumbnail, prefetchSignedUrls } from '@/lib/cloud/files'
import { useCloud, useLibrary } from '@/lib/cloud/context'
import type { MediaItem } from '@/lib/media/types'
import { PlayerContext, type PlayerContextValue, type PlayerState, type SleepTimer } from './context'

const INITIAL: PlayerState = {
  queue: [],
  position: 0,
  order: [],
  playing: false,
  loading: false,
  currentTime: 0,
  duration: 0,
  buffered: 0,
  volume: 1,
  muted: false,
  shuffle: false,
  repeat: 'off',
  rate: 1,
  sleep: null,
  expanded: false,
  request: 0,
}

function shuffled(length: number, first: number): number[] {
  const rest = Array.from({ length }, (_, index) => index).filter((index) => index !== first)
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[rest[i], rest[j]] = [rest[j], rest[i]]
  }
  return [first, ...rest]
}

const SESSION_KEY = 'portee:player'

export function PlayerProvider({ children }: { children: ReactNode }) {
  const { repo } = useCloud()
  const { byId } = useLibrary()
  const audio = useRef<HTMLAudioElement | null>(null)
  const [state, setState] = useState<PlayerState>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as Partial<PlayerState> | null
      return saved ? { ...INITIAL, volume: saved.volume ?? 1, shuffle: saved.shuffle ?? false, repeat: saved.repeat ?? 'off' } : INITIAL
    } catch {
      return INITIAL
    }
  })
  // Latest committed state, for handlers registered once (updated after each render).
  const stateRef = useRef(state)
  useEffect(() => {
    stateRef.current = state
  })
  const loadedId = useRef<string | null>(null)
  /** Media whose file is currently the element's source (set together with `src`). */
  const srcItemId = useRef<string | null>(null)
  const pendingStart = useRef<number | null>(null)

  const currentId = state.queue[state.order[state.position]] ?? null
  const current = (currentId && byId.get(currentId)) || null

  const element = useCallback(() => {
    if (!audio.current) {
      const node = new Audio()
      node.preload = 'auto'
      audio.current = node
    }
    return audio.current
  }, [])

  // ── Load the current track ─────────────────────────────────────────────
  // `loading`, `currentTime` and `duration` are reset by the action that
  // requested the track (play, goTo), not here.
  useEffect(() => {
    if (!currentId || loadedId.current === currentId) return
    const item = repo.get(currentId)
    if (!item) return
    loadedId.current = currentId
    const node = element()
    let cancelled = false
    void getSignedUrl(item.id, 'stream')
      .then((url) => {
        if (cancelled) return
        srcItemId.current = item.id
        node.src = url
        node.playbackRate = item.kind === 'audiobook' ? stateRef.current.rate : 1
        const resumeAt = pendingStart.current ?? (item.kind === 'audiobook' && item.progress && !item.progress.completed ? item.progress.position : 0)
        pendingStart.current = null
        if (resumeAt > 0) node.currentTime = resumeAt
        return node.play()
      })
      .catch((error: unknown) => {
        if (cancelled || (error as DOMException)?.name === 'AbortError') return
        if ((error as DOMException)?.name === 'NotAllowedError') {
          setState((value) => ({ ...value, playing: false, loading: false }))
          return
        }
        toast.error(`Lecture impossible : ${item.title}`)
        setState((value) => ({ ...value, playing: false, loading: false }))
      })
    if (item.kind === 'music') void repo.updateMedia(item.id, { lastOpenedAt: Date.now() }).catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [currentId, element, repo, state.request])

  // ── Element events ─────────────────────────────────────────────────────
  useEffect(() => {
    const node = element()
    const sync = () =>
      setState((value) => ({
        ...value,
        playing: !node.paused,
        currentTime: node.currentTime,
        duration: Number.isFinite(node.duration) ? node.duration : value.duration,
        buffered: node.buffered.length ? node.buffered.end(node.buffered.length - 1) : 0,
      }))
    const onWaiting = () => setState((value) => ({ ...value, loading: true }))
    const onPlaying = () => setState((value) => ({ ...value, loading: false, playing: true }))
    let lastRetry = { id: '', at: 0 }
    const onError = () => {
      // Expired signed URL (or network loss): sign again and continue where we
      // were, once per 30 s and per track, so an unreadable file does not loop.
      const id = srcItemId.current
      if (!id || !node.getAttribute('src')) return
      if (lastRetry.id === id && Date.now() - lastRetry.at < 30_000) {
        toast.error(`Lecture impossible : ${repo.get(id)?.title ?? 'fichier illisible'}`)
        setState((value) => ({ ...value, playing: false, loading: false }))
        return
      }
      lastRetry = { id, at: Date.now() }
      const time = node.currentTime
      void getSignedUrl(id, 'stream', { fresh: true })
        .then((url) => {
          node.src = url
          node.currentTime = time
          return node.play()
        })
        .catch(() => setState((value) => ({ ...value, playing: false, loading: false })))
    }
    const events: Array<[string, () => void]> = [
      ['timeupdate', sync],
      ['durationchange', sync],
      ['progress', sync],
      ['play', sync],
      ['pause', sync],
      ['waiting', onWaiting],
      ['playing', onPlaying],
      ['error', onError],
    ]
    for (const [name, handler] of events) node.addEventListener(name, handler)
    return () => {
      for (const [name, handler] of events) node.removeEventListener(name, handler)
    }
  }, [element, repo])

  // ── Navigation in the queue ────────────────────────────────────────────
  const goTo = useCallback(
    (position: number) => {
      loadedId.current = null
      setState((value) => {
        const id = value.queue[value.order[position]]
        return { ...value, position, loading: true, currentTime: 0, duration: (id && repo.get(id)?.duration) || 0, request: value.request + 1 }
      })
    },
    [repo],
  )

  const next = useCallback(() => {
    const { position, order, repeat } = stateRef.current
    if (position + 1 < order.length) goTo(position + 1)
    else if (repeat === 'all' && order.length) goTo(0)
    else {
      element().pause()
      setState((value) => ({ ...value, playing: false }))
    }
  }, [element, goTo])

  const previous = useCallback(() => {
    const node = element()
    // Like every music player: restart the track unless it just started.
    if (node.currentTime > 4 || stateRef.current.position === 0) node.currentTime = 0
    else goTo(stateRef.current.position - 1)
  }, [element, goTo])

  // End of track: repeat, next, or stop; audiobooks save their completion.
  useEffect(() => {
    const node = element()
    const onEnded = () => {
      const id = loadedId.current
      const item = id ? repo.get(id) : undefined
      if (item?.kind === 'audiobook') {
        void repo.updateMedia(item.id, { progress: { position: 0, duration: node.duration, completed: true, updatedAt: Date.now() } }).catch(() => undefined)
      }
      if (stateRef.current.sleep?.kind === 'chapter') {
        setState((value) => ({ ...value, sleep: null, playing: false }))
        return
      }
      if (stateRef.current.repeat === 'one') {
        node.currentTime = 0
        void node.play()
        return
      }
      next()
    }
    node.addEventListener('ended', onEnded)
    return () => node.removeEventListener('ended', onEnded)
  }, [element, next, repo])

  // ── Audiobook progress (every 15 s while playing, on pause, on track change) and sleep timer ──
  // Depends on the id only: the media document changes at every save, and
  // depending on the object would save again in a loop.
  const saveAudiobookProgress = useCallback(() => {
    // The book whose file is loaded; the end of a book is saved by `ended`.
    const node = audio.current
    const item = srcItemId.current ? repo.get(srcItemId.current) : undefined
    if (!node || item?.kind !== 'audiobook' || !node.currentTime || node.ended) return
    void repo
      .updateMedia(item.id, {
        progress: { position: Math.floor(node.currentTime), duration: Math.floor(node.duration || item.duration || 0), updatedAt: Date.now() },
        lastOpenedAt: Date.now(),
      })
      .catch(() => undefined)
  }, [repo])

  const audiobookId = current?.kind === 'audiobook' ? current.id : null
  useEffect(() => {
    if (!audiobookId) return
    const node = element()
    const timer = window.setInterval(() => {
      if (!node.paused) saveAudiobookProgress()
    }, 15_000)
    node.addEventListener('pause', saveAudiobookProgress)
    return () => {
      window.clearInterval(timer)
      node.removeEventListener('pause', saveAudiobookProgress)
      saveAudiobookProgress()
    }
  }, [audiobookId, element, saveAudiobookProgress])

  useEffect(() => {
    const timer = state.sleep?.kind === 'time' ? state.sleep : null
    if (!timer) return
    const remaining = timer.endsAt - Date.now()
    const handle = window.setTimeout(
      () => {
        // Fade out over a few seconds instead of cutting the voice mid-sentence.
        const node = element()
        const start = node.volume
        let step = 0
        const fade = window.setInterval(() => {
          step += 1
          node.volume = Math.max(0, start * (1 - step / 10))
          if (step >= 10) {
            window.clearInterval(fade)
            node.pause()
            node.volume = start
            setState((value) => ({ ...value, sleep: null }))
          }
        }, 300)
      },
      Math.max(0, remaining),
    )
    return () => window.clearTimeout(handle)
  }, [element, state.sleep])

  // ── Media Session (lock screen, headphones, media keys) ───────────────
  // Primitive dependencies: progress saves must not reset the lock-screen artwork.
  const metaTitle = current?.title ?? null
  const metaArtist = current ? (current.artist ?? current.author ?? current.subtitle ?? '') : ''
  const metaAlbum = current ? (current.album ?? (current.kind === 'audiobook' ? 'Livre audio' : '')) : ''
  const metaThumbnail = current?.thumbnailPath ?? null
  const metaVersion = current?.createdAt ?? 0
  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    const session = navigator.mediaSession
    if (metaTitle === null) {
      session.metadata = null
      return
    }
    let artworkUrl: string | null = null
    const setMetadata = (artwork: MediaImage[]) => {
      session.metadata = new MediaMetadata({ title: metaTitle, artist: metaArtist, album: metaAlbum, artwork })
    }
    setMetadata([])
    void getThumbnail(metaThumbnail, metaVersion)
      .then((blob) => {
        if (!blob) return
        artworkUrl = URL.createObjectURL(blob)
        setMetadata([{ src: artworkUrl, sizes: '512x512', type: blob.type || 'image/webp' }])
      })
      .catch(() => undefined)
    return () => {
      if (artworkUrl) URL.revokeObjectURL(artworkUrl)
    }
  }, [metaAlbum, metaArtist, metaThumbnail, metaTitle, metaVersion])

  const actions = useMemo(() => {
    const play = (items: MediaItem[], startIndex = 0, options: { shuffle?: boolean; startAt?: number } = {}) => {
      if (items.length === 0) return
      const shuffle = options.shuffle ?? (items[0]?.kind === 'music' ? stateRef.current.shuffle : false)
      const order = shuffle ? shuffled(items.length, startIndex) : items.map((_, index) => index)
      loadedId.current = null
      pendingStart.current = options.startAt ?? null
      setState((value) => ({
        ...value,
        queue: items.map((item) => item.id),
        order,
        position: shuffle ? 0 : startIndex,
        shuffle,
        rate: items[0]?.kind === 'audiobook' ? (items[0].preferences?.playbackRate ?? value.rate) : value.rate,
        loading: true,
        currentTime: 0,
        duration: items[startIndex]?.duration ?? 0,
        request: value.request + 1,
      }))
      void prefetchSignedUrls(items.slice(0, 50).map((item) => item.id)).catch(() => undefined)
    }
    return {
      play,
      toggle: () => {
        const node = element()
        if (!loadedId.current) return
        if (node.paused) void node.play().catch(() => undefined)
        else node.pause()
      },
      pause: () => element().pause(),
      next,
      previous,
      seek: (seconds: number) => {
        const node = element()
        node.currentTime = Math.max(0, Math.min(seconds, node.duration || seconds))
      },
      skip: (seconds: number) => {
        const node = element()
        node.currentTime = Math.max(0, Math.min(node.currentTime + seconds, node.duration || node.currentTime + seconds))
      },
      setVolume: (volume: number) => {
        element().volume = volume
        element().muted = false
        setState((value) => ({ ...value, volume, muted: false }))
      },
      toggleMute: () => {
        const node = element()
        node.muted = !node.muted
        setState((value) => ({ ...value, muted: node.muted }))
      },
      toggleShuffle: () =>
        setState((value) => {
          const currentIndex = value.order[value.position] ?? 0
          const shuffle = !value.shuffle
          const order = shuffle ? shuffled(value.queue.length, currentIndex) : value.queue.map((_, index) => index)
          return { ...value, shuffle, order, position: shuffle ? 0 : currentIndex }
        }),
      cycleRepeat: () =>
        setState((value) => ({ ...value, repeat: value.repeat === 'off' ? 'all' : value.repeat === 'all' ? 'one' : 'off' })),
      setRate: (rate: number) => {
        element().playbackRate = rate
        setState((value) => ({ ...value, rate }))
        const id = loadedId.current
        const item = id ? repo.get(id) : undefined
        if (item?.kind === 'audiobook') void repo.updateMedia(item.id, { preferences: { ...(item.preferences ?? {}), playbackRate: rate } }).catch(() => undefined)
      },
      setSleep: (sleep: SleepTimer) => {
        setState((value) => ({ ...value, sleep }))
        if (sleep) toast.success(sleep.kind === 'chapter' ? 'Arrêt à la fin du chapitre' : `Arrêt dans ${Math.round((sleep.endsAt - Date.now()) / 60000)} min`)
      },
      addToQueue: (items: MediaItem[], playNext = false) => {
        if (stateRef.current.queue.length === 0) return play(items)
        setState((value) => {
          const start = value.queue.length
          const queue = [...value.queue, ...items.map((item) => item.id)]
          const added = items.map((_, index) => start + index)
          const order = playNext
            ? [...value.order.slice(0, value.position + 1), ...added, ...value.order.slice(value.position + 1)]
            : [...value.order, ...added]
          return { ...value, queue, order }
        })
        toast.success(playNext ? 'Lu ensuite' : 'Ajouté à la file d’attente')
      },
      removeFromQueue: (orderIndex: number) =>
        setState((value) => {
          if (orderIndex === value.position) return value
          const order = value.order.filter((_, index) => index !== orderIndex)
          return { ...value, order, position: orderIndex < value.position ? value.position - 1 : value.position }
        }),
      jumpTo: (orderIndex: number) => goTo(orderIndex),
      stop: () => {
        const node = element()
        saveAudiobookProgress()
        node.pause()
        srcItemId.current = null
        node.removeAttribute('src')
        node.load()
        loadedId.current = null
        setState((value) => ({ ...INITIAL, volume: value.volume, shuffle: value.shuffle, repeat: value.repeat, request: value.request }))
      },
      setExpanded: (expanded: boolean) => setState((value) => ({ ...value, expanded })),
    }
  }, [element, goTo, next, previous, repo, saveAudiobookProgress])

  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    const session = navigator.mediaSession
    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      ['play', () => actions.toggle()],
      ['pause', () => actions.pause()],
      ['previoustrack', () => actions.previous()],
      ['nexttrack', () => actions.next()],
      ['seekbackward', (details) => actions.skip(-(details.seekOffset ?? (current?.kind === 'audiobook' ? 15 : 10)))],
      ['seekforward', (details) => actions.skip(details.seekOffset ?? (current?.kind === 'audiobook' ? 30 : 10))],
      ['seekto', (details) => details.seekTime !== undefined && actions.seek(details.seekTime)],
      ['stop', () => actions.stop()],
    ]
    for (const [action, handler] of handlers) {
      try {
        session.setActionHandler(action, handler)
      } catch {
        // Action not supported by this browser.
      }
    }
  }, [actions, current?.kind])

  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    navigator.mediaSession.playbackState = state.playing ? 'playing' : current ? 'paused' : 'none'
    if (current && state.duration > 0 && 'setPositionState' in navigator.mediaSession) {
      try {
        navigator.mediaSession.setPositionState({ duration: state.duration, position: Math.min(state.currentTime, state.duration), playbackRate: element().playbackRate })
      } catch {
        // Invalid state while switching tracks.
      }
    }
  }, [current, element, state.currentTime, state.duration, state.playing])

  // Remember the volume and play modes on this device.
  useEffect(() => {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ volume: state.volume, shuffle: state.shuffle, repeat: state.repeat }))
  }, [state.volume, state.shuffle, state.repeat])

  useEffect(() => () => audio.current?.pause(), [])

  const value = useMemo<PlayerContextValue>(() => ({ ...state, ...actions, current }), [state, actions, current])
  return <PlayerContext value={value}>{children}</PlayerContext>
}
