/**
 * Video player for films, episodes and personal videos.
 *
 * Streaming: the <video> element reads a short-lived signed URL with HTTP
 * Range requests straight from Cloud Storage (seeking anywhere without
 * downloading the file). Converted HLS versions play with hls.js (adaptive
 * quality, audio track choice), each segment being read with the user's
 * ID token through the Storage security rules.
 */
import {
  AudioLines,
  ChevronLeft,
  Download,
  Gauge,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  SkipForward,
  Subtitles,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react'
import { AnimatePresence, m } from 'motion/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { Button, IconButton } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Feedback'
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@/components/ui/Menu'
import { Slider } from '@/components/ui/Slider'
import { useAutoHide } from '@/features/reader/useAutoHide'
import { useFullscreen } from '@/features/reader/useFullscreen'
import { useWakeLock } from '@/features/reader/useWakeLock'
import { cn } from '@/lib/cn'
import { api } from '@/lib/cloud/api'
import { downloadOriginal, fetchObject, getSignedUrl, objectUrl } from '@/lib/cloud/files'
import { getFirebase } from '@/lib/cloud/firebase'
import { useLibrary } from '@/lib/cloud/context'
import { formatClock } from '@/lib/format'
import { isTypingTarget, useDocumentTitle, useLatest } from '@/lib/hooks'
import { useMediaItem, useProgressSaver } from '@/lib/media/hooks'
import { languageLabel } from '@/lib/media/names'
import type { MediaItem } from '@/lib/media/types'
import { subtitlePath } from '@/shared/kinds'
import { ConversionDialog } from './ConversionDialog'

const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]

type AudioTrackList = { length: number; [index: number]: { enabled: boolean; label: string; language: string } }

/** Safari exposes the audio tracks of the file: only one may be enabled. */
function enableNativeAudioTrack(element: HTMLVideoElement | null, index: number) {
  const native = (element as (HTMLVideoElement & { audioTracks?: AudioTrackList }) | null)?.audioTracks
  if (!native) return
  for (let i = 0; i < native.length; i++) native[i].enabled = i === index
}

function nextEpisode(item: MediaItem, media: readonly MediaItem[]): MediaItem | null {
  if (item.kind !== 'episode' || !item.seriesId) return null
  const episodes = media
    .filter((entry) => entry.kind === 'episode' && entry.seriesId === item.seriesId && entry.status === 'ready' && entry.deletedAt === null)
    .sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0))
  const index = episodes.findIndex((entry) => entry.id === item.id)
  return index >= 0 ? (episodes[index + 1] ?? null) : null
}

export function VideoPlayerPage() {
  const { mediaId } = useParams()
  const item = useMediaItem(mediaId)
  const { status } = useLibrary()
  const navigate = useNavigate()
  useDocumentTitle(item?.title ?? null)

  if (!item) {
    return (
      <div className="fixed inset-0 flex flex-col items-center justify-center gap-6 bg-black text-white">
        {status === 'loading' ? <Spinner label="Chargement" /> : <p className="text-[15px]">Cette vidéo n’existe pas ou a été supprimée.</p>}
        {status !== 'loading' && (
          <Button variant="secondary" onClick={() => navigate('/', { replace: true })}>
            Retour à l’accueil
          </Button>
        )}
      </div>
    )
  }
  return <Player key={item.id} item={item} />
}

function Player({ item }: { item: MediaItem }) {
  const navigate = useNavigate()
  const { media } = useLibrary()
  const container = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [ready, setReady] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [waiting, setWaiting] = useState(true)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(item.duration ?? 0)
  const [buffered, setBuffered] = useState(0)
  const [volume, setVolume] = useState(() => Number(localStorage.getItem('portee:volume') ?? 1))
  const [muted, setMuted] = useState(false)
  const [rate, setRate] = useState(item.preferences?.playbackRate ?? 1)
  const [scrub, setScrub] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [subtitleUrls, setSubtitleUrls] = useState<Array<{ id: string; label: string; language: string; url: string }>>([])
  const [activeSubtitle, setActiveSubtitle] = useState<string | null>(item.preferences?.subtitleTrack ?? null)
  const [audioTracks, setAudioTracks] = useState<Array<{ index: number; label: string }>>([])
  const [audioTrack, setAudioTrack] = useState(0)
  const [menuOpen, setMenuOpen] = useState(false)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [converting, setConverting] = useState(false)
  const hlsRef = useRef<{ destroy: () => void; audioTrack: number; audioTracks: Array<{ name: string; lang?: string }> } | null>(null)
  const resumeFrom = useRef<number | null>(null)

  const upNext = useMemo(() => nextEpisode(item, media), [item, media])
  const fullscreen = useFullscreen(container)
  const controls = useAutoHide({ enabled: playing, delay: 2800, pinned: !playing || menuOpen || scrub !== null })
  const { save, flush } = useProgressSaver(item.id)
  useWakeLock(playing)

  // Effects below depend on primitive values only: the media document changes
  // at every progress save, and an object dependency would re-run them
  // (re-binding events, flushing progress, refetching subtitles) each time.
  const conversion = item.conversion?.status === 'ready' ? item.conversion : null
  const variant = conversion ? 'converted' : 'original'
  const hlsPath = conversion?.mode === 'hls' ? (conversion.outputPath ?? null) : null
  const upNextRef = useLatest(upNext)
  // Resume position, read once when the video opens.
  const [startAt] = useState(() => (item.progress && !item.progress.completed && item.progress.position > 10 ? item.progress.position : 0))
  const subtitleSpec = JSON.stringify(
    (item.tracks?.subtitles ?? []).filter((track) => !track.embedded).map(({ id, label, language, isDefault }) => ({ id, label, language, isDefault })),
  )
  const subtitle = [item.kind === 'episode' && item.season ? `S${String(item.season).padStart(2, '0')}E${String(item.episode ?? 0).padStart(2, '0')}` : null, item.year].filter(Boolean).join(' · ')

  // ── Source: converted HLS, converted MP4 or original ───────────────────
  useEffect(() => {
    const element = video.current
    if (!element) return
    let cancelled = false
    const start = startAt
    resumeFrom.current = start

    const load = async () => {
      if (hlsPath) {
        const { default: Hls } = await import('hls.js')
        if (Hls.isSupported()) {
          const user = getFirebase().auth.currentUser
          let token = (await user?.getIdToken()) ?? ''
          const refresh = window.setInterval(async () => (token = (await user?.getIdToken()) ?? token), 10 * 60 * 1000)
          const base = 'https://hls.portee.invalid/'
          const hls = new Hls({
            startPosition: start,
            xhrSetup: (xhr, url) => {
              // Relative segment URIs resolve against the fake base: map them to the Firebase endpoint.
              const path = decodeURIComponent(url.startsWith(base) ? url.slice(base.length).split('?')[0] : url)
              xhr.open('GET', objectUrl(path), true)
              xhr.setRequestHeader('Authorization', `Firebase ${token}`)
            },
          })
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            setAudioTracks(hls.audioTracks.map((track, index) => ({ index, label: track.name || languageLabel(track.lang) })))
          })
          hls.loadSource(`${base}${hlsPath}`)
          hls.attachMedia(element)
          hlsRef.current = Object.assign(hls, {
            destroy: () => {
              window.clearInterval(refresh)
              Hls.prototype.destroy.call(hls)
            },
          })
          return
        }
      }
      const url = await getSignedUrl(item.id, 'stream', { variant })
      if (cancelled) return
      element.src = url
    }
    load().catch(() => !cancelled && setError('La vidéo ne peut pas être chargée. Vérifiez votre connexion.'))
    return () => {
      cancelled = true
      hlsRef.current?.destroy()
      hlsRef.current = null
      element.removeAttribute('src')
      element.load()
    }
  }, [item.id, hlsPath, startAt, variant])

  // ── Subtitles (WebVTT read with the user's token, served as blob URLs) ─
  useEffect(() => {
    const tracks = JSON.parse(subtitleSpec) as Array<{ id: string; label?: string; language?: string; isDefault?: boolean }>
    if (!tracks.length) return
    let urls: string[] = []
    let cancelled = false
    void Promise.all(
      tracks.map(async (track) => {
        const blob = await fetchObject(subtitlePath(getFirebase().auth.currentUser!.uid, item.id, track.id))
        return { id: track.id, label: track.label ?? languageLabel(track.language), language: track.language ?? 'und', url: URL.createObjectURL(blob) }
      }),
    )
      .then((loaded) => {
        urls = loaded.map((entry) => entry.url)
        if (cancelled) return urls.forEach((url) => URL.revokeObjectURL(url))
        setSubtitleUrls(loaded)
        setActiveSubtitle((current) => current ?? tracks.find((track) => track.isDefault)?.id ?? null)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [item.id, subtitleSpec])

  useEffect(() => {
    const element = video.current
    if (!element) return
    for (const track of Array.from(element.textTracks)) {
      const entry = subtitleUrls.find((candidate) => candidate.label === track.label)
      track.mode = entry && entry.id === activeSubtitle ? 'showing' : 'disabled'
    }
  }, [activeSubtitle, subtitleUrls])

  useEffect(() => {
    if (video.current) video.current.volume = volume
  }, [volume])

  // ── Element events ─────────────────────────────────────────────────────
  useEffect(() => {
    const element = video.current
    if (!element) return
    let loadedOnce = false
    let lastRetry = 0
    const onLoaded = () => {
      loadedOnce = true
      setDuration(element.duration || item.duration || 0)
      setReady(true)
      if (resumeFrom.current && !hlsRef.current) {
        element.currentTime = resumeFrom.current
        toast(`Reprise à ${formatClock(resumeFrom.current)}`, { action: { label: 'Recommencer', onClick: () => (element.currentTime = 0) } })
      }
      resumeFrom.current = null
      const native = (element as HTMLVideoElement & { audioTracks?: AudioTrackList }).audioTracks
      if (native && native.length > 1) {
        setAudioTracks(Array.from({ length: native.length }, (_, index) => ({ index, label: native[index].label || languageLabel(native[index].language) })))
      }
      void element.play().catch(() => setPlaying(false))
    }
    const onTime = () => {
      setTime(element.currentTime)
      if (element.buffered.length) setBuffered(element.buffered.end(element.buffered.length - 1))
      if (element.duration) save({ position: Math.floor(element.currentTime), duration: Math.floor(element.duration), completed: element.currentTime / element.duration > 0.95 })
    }
    const onPlay = () => setPlaying(true)
    const onPause = () => {
      setPlaying(false)
      if (element.duration) save({ position: Math.floor(element.currentTime), duration: Math.floor(element.duration), completed: element.currentTime / element.duration > 0.95 }, true)
    }
    const onEnded = () => {
      save({ position: Math.floor(element.duration), duration: Math.floor(element.duration), completed: true }, true)
      if (upNextRef.current) setCountdown(10)
    }
    const onError = () => {
      const code = element.error?.code
      // An expired signed URL (after a long pause) or a network loss surfaces as a
      // network error, or as an unsupported source once the file had already been
      // read: sign a new URL and continue where playback stopped (once per 30 s,
      // so a really unreadable file still ends on the error message).
      const recoverable = code === MediaError.MEDIA_ERR_NETWORK || (code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED && loadedOnce)
      if (recoverable && !hlsRef.current && Date.now() - lastRetry > 30_000) {
        lastRetry = Date.now()
        const at = element.currentTime
        getSignedUrl(item.id, 'stream', { fresh: true, variant })
          .then((url) => {
            element.src = url
            element.currentTime = at
            return element.play()
          })
          .catch(() => setError('La lecture a été interrompue. Vérifiez votre connexion.'))
        return
      }
      setError(
        code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED || code === MediaError.MEDIA_ERR_DECODE
          ? 'Ce navigateur ne sait pas lire ce format ou ce codec.'
          : 'La lecture a été interrompue.',
      )
    }
    const events: Array<[string, () => void]> = [
      ['loadedmetadata', onLoaded],
      ['timeupdate', onTime],
      ['progress', onTime],
      ['play', onPlay],
      ['pause', onPause],
      ['ended', onEnded],
      ['error', onError],
      ['waiting', () => setWaiting(true)],
      ['playing', () => setWaiting(false)],
      ['canplay', () => setWaiting(false)],
    ]
    for (const [name, handler] of events) element.addEventListener(name, handler)
    return () => {
      for (const [name, handler] of events) element.removeEventListener(name, handler)
      flush()
    }
  }, [item.id, item.duration, save, flush, upNextRef, variant])

  // ── Next episode countdown ─────────────────────────────────────────────
  useEffect(() => {
    if (countdown === null || !upNext) return
    if (countdown <= 0) {
      navigate(`/lecture/${upNext.id}`, { replace: true })
      return
    }
    const timer = window.setTimeout(() => setCountdown((value) => (value === null ? null : value - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [countdown, navigate, upNext])

  // ── Actions ────────────────────────────────────────────────────────────
  const toggle = useCallback(() => {
    const element = video.current
    if (!element) return
    if (element.paused) void element.play()
    else element.pause()
  }, [])

  const seekTo = useCallback((seconds: number) => {
    const element = video.current
    if (!element) return
    element.currentTime = Math.max(0, Math.min(seconds, element.duration || seconds))
    controls.show()
  }, [controls])

  const changeVolume = useCallback((next: number) => {
    const element = video.current
    if (!element) return
    element.volume = next
    element.muted = next === 0
    setVolume(next)
    setMuted(next === 0)
    localStorage.setItem('portee:volume', String(next))
  }, [])

  const changeRate = (next: number) => {
    if (video.current) video.current.playbackRate = next
    setRate(next)
  }

  const chooseAudio = (index: number) => {
    setAudioTrack(index)
    if (hlsRef.current) {
      hlsRef.current.audioTrack = index
      return
    }
    enableNativeAudioTrack(video.current, index)
  }

  const pip = async () => {
    const element = video.current
    if (!element) return
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture()
      else await element.requestPictureInPicture()
    } catch {
      toast.error('Image dans l’image indisponible dans ce navigateur.')
    }
  }

  const back = useCallback(() => {
    if (window.history.length > 1) navigate(-1)
    else navigate('/', { replace: true })
  }, [navigate])

  // ── Keyboard shortcuts ─────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target) || event.metaKey || event.ctrlKey || event.altKey) return
      // Keys belong to an open menu or dialog (arrows to move in it, Escape to close it, not to leave the player).
      if (menuOpen || converting || event.defaultPrevented) return
      const element = video.current
      if (!element) return
      const key = event.key.toLowerCase()
      if (key === ' ' || key === 'k') toggle()
      else if (key === 'arrowleft' || key === 'j') seekTo(element.currentTime - (key === 'j' ? 10 : 5))
      else if (key === 'arrowright' || key === 'l') seekTo(element.currentTime + (key === 'l' ? 10 : 5))
      else if (key === 'arrowup') changeVolume(Math.min(1, element.volume + 0.1))
      else if (key === 'arrowdown') changeVolume(Math.max(0, element.volume - 0.1))
      else if (key === 'm') changeVolume(element.muted || element.volume === 0 ? 1 : 0)
      else if (key === 'f') void fullscreen.toggle()
      else if (key === 'p') void pip()
      else if (key === 'c' && subtitleUrls.length) setActiveSubtitle((current) => (current ? null : subtitleUrls[0].id))
      else if (key === 'n' && event.shiftKey && upNext) navigate(`/lecture/${upNext.id}`, { replace: true })
      else if (key === 'escape' && !fullscreen.active) back()
      else return
      event.preventDefault()
      controls.show()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }) // re-bound every render: always uses the latest state

  const shownTime = scrub ?? time
  const canPip = typeof document !== 'undefined' && document.pictureInPictureEnabled

  return (
    <div
      ref={container}
      className={cn('fixed inset-0 z-[60] select-none bg-black text-white', !controls.visible && playing && 'cursor-none')}
      onPointerMove={controls.show}
      onPointerDown={controls.show}
    >
      <video
        ref={video}
        className="absolute inset-0 h-full w-full object-contain"
        playsInline
        preload="metadata"
        onClick={() => (controls.visible ? toggle() : controls.show())}
        onDoubleClick={() => void fullscreen.toggle()}
      >
        {subtitleUrls.map((track) => (
          <track key={track.id} kind="subtitles" src={track.url} srcLang={track.language} label={track.label} />
        ))}
      </video>

      {(waiting || !ready) && !error && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <Spinner size={36} label="Chargement de la vidéo" />
        </div>
      )}

      {error && (
        <div className="absolute inset-0 flex items-center justify-center p-6">
          <div className="max-w-md rounded-2xl bg-white/10 p-6 text-center backdrop-blur-xl">
            <p className="text-[17px] font-semibold">{error}</p>
            <p className="mt-2 text-sm text-white/70">
              {item.technical?.container ? `${item.technical.container}` : ''}
              {item.technical?.videoCodec ? ` · ${item.technical.videoCodec}` : ''}
              {item.technical?.audioCodec ? ` · ${item.technical.audioCodec}` : ''}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Button variant="secondary" onClick={() => void downloadOriginal(item.id)}>
                <Download size={16} /> Télécharger l’original
              </Button>
              <Button onClick={() => setConverting(true)}>
                <Wand2 size={16} /> Convertir…
              </Button>
            </div>
          </div>
        </div>
      )}

      <AnimatePresence>
        {(controls.visible || !playing) && !error && (
          <m.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="pointer-events-none absolute inset-0">
            <div className="pt-safe pointer-events-auto absolute inset-x-0 top-0 bg-gradient-to-b from-black/70 to-transparent px-3 pb-10">
              <div className="flex h-14 items-center gap-2">
                <IconButton label="Retour" onClick={back} icon={<ChevronLeft size={24} strokeWidth={1.5} />} className="text-white hover:bg-white/15 hover:text-white" />
                <div className="min-w-0">
                  <h1 className="truncate text-[15px] font-semibold">{item.title}</h1>
                  {subtitle && <p className="truncate text-[13px] text-white/70">{subtitle}</p>}
                </div>
              </div>
            </div>

            <div className="pointer-events-auto absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-4 pt-16 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
              <div className="relative">
                <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full" aria-hidden>
                  <div className="h-full bg-white/25" style={{ width: `${duration ? (buffered / duration) * 100 : 0}%` }} />
                </div>
                <Slider
                  min={0}
                  max={Math.max(1, duration)}
                  step={1}
                  value={Math.min(shownTime, duration || shownTime)}
                  onValueChange={(value) => setScrub(value)}
                  onValueCommit={([value]) => {
                    seekTo(value)
                    setScrub(null)
                  }}
                  label="Position dans la vidéo"
                  valueText={`${formatClock(shownTime)} sur ${formatClock(duration)}`}
                  className="[&_[role=slider]]:size-4 [&>span:first-child]:bg-white/20 [&>span:first-child>span]:bg-white"
                />
              </div>
              <div className="mt-2 flex items-center gap-1">
                <IconButton label={playing ? 'Pause' : 'Lecture'} onClick={toggle} icon={playing ? <Pause size={22} className="fill-current" /> : <Play size={22} className="fill-current" />} className="text-white hover:bg-white/15 hover:text-white" />
                <IconButton label="Reculer de 10 secondes" onClick={() => seekTo(time - 10)} icon={<RotateCcw size={20} strokeWidth={1.5} />} className="text-white hover:bg-white/15 hover:text-white" />
                <IconButton label="Avancer de 10 secondes" onClick={() => seekTo(time + 10)} icon={<RotateCw size={20} strokeWidth={1.5} />} className="text-white hover:bg-white/15 hover:text-white" />
                <div className="hidden items-center gap-1 sm:flex">
                  <IconButton
                    label={muted || volume === 0 ? 'Réactiver le son' : 'Couper le son'}
                    onClick={() => changeVolume(muted || volume === 0 ? 1 : 0)}
                    icon={muted || volume === 0 ? <VolumeX size={20} strokeWidth={1.5} /> : <Volume2 size={20} strokeWidth={1.5} />}
                    className="text-white hover:bg-white/15 hover:text-white"
                  />
                  <Slider min={0} max={1} step={0.05} value={muted ? 0 : volume} onValueChange={changeVolume} label="Volume" className="w-24 [&>span:first-child]:bg-white/20 [&>span:first-child>span]:bg-white" />
                </div>
                <span className="ml-2 text-[13px] text-white/80 tabular">
                  {formatClock(shownTime)} / {formatClock(duration)}
                </span>
                <div className="ml-auto flex items-center gap-1">
                  {upNext && (
                    <IconButton label={`Épisode suivant : ${upNext.title}`} onClick={() => navigate(`/lecture/${upNext.id}`, { replace: true })} icon={<SkipForward size={20} className="fill-current" />} className="text-white hover:bg-white/15 hover:text-white" />
                  )}
                  <Menu onOpenChange={setMenuOpen}>
                    <MenuTrigger asChild>
                      <IconButton label="Vitesse de lecture" icon={<Gauge size={20} strokeWidth={1.5} />} className="text-white hover:bg-white/15 hover:text-white" />
                    </MenuTrigger>
                    <MenuContent side="top">
                      <MenuLabel>Vitesse</MenuLabel>
                      {RATES.map((value) => (
                        <MenuItem key={value} onSelect={() => changeRate(value)} className={cn(value === rate && 'font-semibold')}>
                          {value === 1 ? 'Normale' : `${value.toLocaleString('fr-FR')}×`}
                        </MenuItem>
                      ))}
                    </MenuContent>
                  </Menu>
                  {audioTracks.length > 1 && (
                    <Menu onOpenChange={setMenuOpen}>
                      <MenuTrigger asChild>
                        <IconButton label="Piste audio" icon={<AudioLines size={20} strokeWidth={1.5} />} className="text-white hover:bg-white/15 hover:text-white" />
                      </MenuTrigger>
                      <MenuContent side="top">
                        <MenuLabel>Piste audio</MenuLabel>
                        {audioTracks.map((track) => (
                          <MenuItem key={track.index} onSelect={() => chooseAudio(track.index)} className={cn(track.index === audioTrack && 'font-semibold')}>
                            {track.label}
                          </MenuItem>
                        ))}
                      </MenuContent>
                    </Menu>
                  )}
                  {subtitleUrls.length > 0 && (
                    <Menu onOpenChange={setMenuOpen}>
                      <MenuTrigger asChild>
                        <IconButton label="Sous-titres" icon={<Subtitles size={20} strokeWidth={1.5} className={cn(activeSubtitle && 'fill-current/20')} />} className="text-white hover:bg-white/15 hover:text-white" />
                      </MenuTrigger>
                      <MenuContent side="top">
                        <MenuLabel>Sous-titres</MenuLabel>
                        <MenuItem onSelect={() => setActiveSubtitle(null)} className={cn(!activeSubtitle && 'font-semibold')}>
                          Désactivés
                        </MenuItem>
                        {subtitleUrls.map((track) => (
                          <MenuItem key={track.id} onSelect={() => setActiveSubtitle(track.id)} className={cn(track.id === activeSubtitle && 'font-semibold')}>
                            {track.label}
                          </MenuItem>
                        ))}
                      </MenuContent>
                    </Menu>
                  )}
                  {canPip && <IconButton label="Image dans l’image" onClick={() => void pip()} icon={<PictureInPicture2 size={20} strokeWidth={1.5} />} className="text-white hover:bg-white/15 hover:text-white" />}
                  {fullscreen.supported && (
                    <IconButton
                      label={fullscreen.active ? 'Quitter le plein écran' : 'Plein écran'}
                      onClick={() => void fullscreen.toggle()}
                      icon={fullscreen.active ? <Minimize size={20} strokeWidth={1.5} /> : <Maximize size={20} strokeWidth={1.5} />}
                      className="text-white hover:bg-white/15 hover:text-white"
                    />
                  )}
                </div>
              </div>
            </div>
          </m.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {countdown !== null && upNext && (
          <m.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="absolute right-4 bottom-28 w-[min(360px,calc(100vw-2rem))] rounded-2xl bg-white/12 p-4 backdrop-blur-xl sm:right-6">
            <p className="text-[13px] text-white/70">Épisode suivant dans {countdown} s</p>
            <p className="mt-1 truncate text-[15px] font-semibold">{upNext.title}</p>
            <div className="mt-3 flex gap-2">
              <Button size="sm" onClick={() => navigate(`/lecture/${upNext.id}`, { replace: true })}>
                Lire maintenant
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setCountdown(null)}>
                Annuler
              </Button>
            </div>
          </m.div>
        )}
      </AnimatePresence>

      {converting && <ConversionDialog item={item} open={converting} onOpenChange={setConverting} />}
      <ConversionWatcher item={item} />
    </div>
  )
}

/** Polls a running conversion until the browser-compatible version is ready. */
function ConversionWatcher({ item }: { item: MediaItem }) {
  const status = item.conversion?.status
  useEffect(() => {
    if (status !== 'pending' && status !== 'running') return
    const timer = window.setInterval(() => void api.getConversionStatus(item.id).catch(() => undefined), 20_000)
    return () => window.clearInterval(timer)
  }, [item.id, status])
  return null
}
