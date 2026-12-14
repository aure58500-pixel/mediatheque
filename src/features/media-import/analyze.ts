/**
 * Analysis of a file before upload, entirely in the browser:
 *  - real format from the first bytes (never the extension alone);
 *  - category suggestion (film, episode, music…);
 *  - metadata: tags, duration, resolution, tracks and codecs (MediaInfo,
 *    WebAssembly, reads only the parts of the file it needs), EXIF, PDF and
 *    EPUB information;
 *  - thumbnail: video frame, album cover, first page, photo;
 *  - fingerprint for duplicate detection.
 */
import { unzip, type Unzipped } from 'fflate'
import { canvasToImage, decodeImage, releaseCanvas } from '@/features/import/fileAnalysis'
import { fingerprint } from '@/lib/media/fingerprint'
import { cleanTitle, parseEpisodeName, parseMovieName, parseTrackName, srtToVtt, subtitleLanguage, baseName, languageLabel } from '@/lib/media/names'
import { openPdfDocument } from '@/lib/pdf/pdfjs'
import { FORMATS, SNIFF_BYTES, formatFromExtension, mimeForFormat, sniffFormat, type FormatId } from '@/shared/formats'
import { readId3 } from './id3'
import { KIND_FORMATS, LIMITS, type MediaKind } from '@/shared/kinds'
import type { SubtitleUpload } from '@/lib/cloud/uploads'

const THUMBNAIL_WIDTH = 640

export class AnalysisError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AnalysisError'
  }
}

export interface MediaAnalysis {
  kind: MediaKind
  format: FormatId
  mime: string
  title: string
  /** Second line shown while importing (artist, series, author…). */
  detail: string | null
  metadata: Record<string, unknown>
  thumbnail: Blob | null
  subtitles: SubtitleUpload[]
  fingerprint: string | null
  /** Shown in the import list, e.g. a format some browsers cannot play. */
  notes: string[]
  /** Series to create or reuse, for episodes. */
  seriesTitle: string | null
}

// ── MediaInfo (WebAssembly, loaded on demand) ─────────────────────────────

interface Track {
  '@type': string
  [key: string]: unknown
}

type MediaInfoInstance = { analyzeData: (size: number, read: (size: number, offset: number) => Promise<Uint8Array>) => Promise<{ media?: { track?: Track[] } }>; close: () => void }

let mediaInfo: Promise<MediaInfoInstance> | null = null

async function getMediaInfo(): Promise<MediaInfoInstance> {
  mediaInfo ??= Promise.all([import('mediainfo.js'), import('mediainfo.js/MediaInfoModule.wasm?url')]).then(
    async ([module, wasm]) =>
      (await module.default({ format: 'object', coverData: true, locateFile: () => wasm.default })) as unknown as MediaInfoInstance,
  )
  mediaInfo.catch(() => (mediaInfo = null))
  return mediaInfo
}

/** A MediaInfo instance analyses one file at a time: concurrent calls would mix their results. */
let probeQueue: Promise<unknown> = Promise.resolve()

async function probe(file: File): Promise<Track[]> {
  const analyse = async () => {
    const instance = await getMediaInfo()
    const result = await instance.analyzeData(file.size, async (size, offset) => new Uint8Array(await file.slice(offset, offset + size).arrayBuffer()))
    return result.media?.track ?? []
  }
  const run = probeQueue.then(analyse, analyse)
  probeQueue = run.catch(() => undefined)
  try {
    return await run
  } catch {
    return []
  }
}

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null)
const number = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number.parseFloat(value) : Number.NaN
  return Number.isFinite(parsed) ? parsed : null
}

// ── Browser helpers ───────────────────────────────────────────────────────

async function head(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer())
}

function scaledCanvas(width: number, height: number, maxWidth = THUMBNAIL_WIDTH) {
  const ratio = Math.min(1, maxWidth / width)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * ratio))
  canvas.height = Math.max(1, Math.round(height * ratio))
  return canvas
}

async function imageThumbnail(blob: Blob, maxWidth = THUMBNAIL_WIDTH): Promise<{ thumbnail: Blob; width: number; height: number } | null> {
  try {
    const image = await decodeImage(blob)
    try {
      const canvas = scaledCanvas(image.width, image.height, maxWidth)
      const context = canvas.getContext('2d')
      if (!context) return null
      context.imageSmoothingQuality = 'high'
      context.drawImage(image.source, 0, 0, canvas.width, canvas.height)
      const thumbnail = await canvasToImage(canvas)
      releaseCanvas(canvas)
      return { thumbnail, width: image.width, height: image.height }
    } finally {
      image.close()
    }
  } catch {
    return null
  }
}

/** Duration, size and a frame (at 10 %, at most 2 minutes in) read by the browser itself. */
function videoFrame(file: File): Promise<{ duration: number; width: number; height: number; thumbnail: Blob | null } | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video')
    const url = URL.createObjectURL(file)
    let settled = false
    const done = (value: { duration: number; width: number; height: number; thumbnail: Blob | null } | null) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(url)
      resolve(value)
    }
    const timer = window.setTimeout(() => done(null), 15_000)
    video.muted = true
    video.preload = 'metadata'
    video.playsInline = true
    video.onerror = () => done(null)
    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) ? video.duration : 0
      if (!video.videoWidth) return done({ duration, width: 0, height: 0, thumbnail: null })
      video.currentTime = Math.min(120, Math.max(1, duration * 0.1))
    }
    video.onseeked = async () => {
      const canvas = scaledCanvas(video.videoWidth, video.videoHeight)
      canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
      const thumbnail = await canvasToImage(canvas).catch(() => null)
      releaseCanvas(canvas)
      done({ duration: video.duration, width: video.videoWidth, height: video.videoHeight, thumbnail })
    }
    video.src = url
  })
}

function audioDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const audio = document.createElement('audio')
    const url = URL.createObjectURL(file)
    const timer = window.setTimeout(() => finish(0), 10_000)
    function finish(value: number) {
      window.clearTimeout(timer)
      URL.revokeObjectURL(url)
      resolve(value)
    }
    audio.preload = 'metadata'
    audio.onloadedmetadata = () => finish(Number.isFinite(audio.duration) ? audio.duration : 0)
    audio.onerror = () => finish(0)
    audio.src = url
  })
}

function base64ToBlob(data: string): Blob | null {
  try {
    const binary = atob(data)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return new Blob([bytes])
  } catch {
    return null
  }
}

// ── Category suggestion ───────────────────────────────────────────────────

function suggestKind(format: FormatId, fileName: string, preferred: MediaKind | null, duration: number): MediaKind {
  if (preferred && KIND_FORMATS[preferred].includes(format)) return preferred
  const family = FORMATS[format].family
  if (family === 'video') {
    if (parseEpisodeName(fileName)) return 'episode'
    return duration >= 50 * 60 ? 'movie' : 'video'
  }
  if (family === 'audio') {
    if (format === 'm4b' || /\b(livre audio|audiobook|chapitre|chapter)\b/i.test(fileName) || duration >= 90 * 60) return 'audiobook'
    return 'music'
  }
  if (family === 'image') return 'photo'
  if (format === 'epub') return 'ebook'
  if (format === 'pdf') return 'ebook'
  return 'document'
}

// ── Per-family analysis ───────────────────────────────────────────────────

/** Codec names that every current browser decodes in an MP4 or WebM container. */
const UNIVERSAL_VIDEO = ['avc', 'vp8', 'vp9', 'av1']
const UNIVERSAL_AUDIO = ['aac', 'mpeg audio', 'opus', 'vorbis', 'flac']

async function analyzeVideo(file: File, format: FormatId) {
  const [tracks, frame] = await Promise.all([probe(file), videoFrame(file)])
  const general = tracks.find((track) => track['@type'] === 'General')
  const video = tracks.find((track) => track['@type'] === 'Video')
  const audios = tracks.filter((track) => track['@type'] === 'Audio')
  const texts = tracks.filter((track) => track['@type'] === 'Text')

  const duration = frame?.duration || number(general?.Duration) || 0
  const width = frame?.width || number(video?.Width) || 0
  const height = frame?.height || number(video?.Height) || 0
  const videoCodec = text(video?.Format)?.toLowerCase() ?? null
  const audioCodec = text(audios[0]?.Format)?.toLowerCase() ?? null
  const containerOk = format === 'mp4' || format === 'm4v' || format === 'webm' || format === 'mov'
  const codecsOk =
    (!videoCodec || UNIVERSAL_VIDEO.some((codec) => videoCodec.startsWith(codec))) &&
    (!audioCodec || UNIVERSAL_AUDIO.some((codec) => audioCodec.startsWith(codec)))
  const playable = !tracks.length ? 'unknown' : containerOk && codecsOk ? 'direct' : 'needs-conversion'

  const metadata: Record<string, unknown> = {
    duration: Math.round(duration),
    ...(width ? { width, height } : {}),
    technical: {
      container: text(general?.Format) ?? FORMATS[format].label,
      videoCodec: text(video?.Format),
      audioCodec: text(audios[0]?.Format),
      bitrate: number(general?.OverallBitRate),
      frameRate: number(video?.FrameRate),
      hdr: Boolean(text(video?.HDR_Format)),
      playable,
    },
    tracks: {
      audio: audios.map((track, index) => ({
        index,
        language: text(track.Language),
        codec: text(track.Format),
        channels: number(track.Channels) ?? undefined,
        title: text(track.Title),
        isDefault: track.Default === 'Yes',
      })),
      subtitles: texts.map((track, index) => ({
        id: `embedded-${index}`,
        language: text(track.Language),
        label: text(track.Title) ?? languageLabel(text(track.Language)),
        codec: text(track.Format),
        embedded: true,
        isDefault: track.Default === 'Yes',
      })),
    },
  }
  const notes: string[] = []
  if (playable === 'needs-conversion') {
    notes.push(
      format === 'mkv' || format === 'avi' || format === 'mpegts'
        ? `${FORMATS[format].label} : lisible dans certains navigateurs seulement, conversion possible ensuite.`
        : 'Codec non lisible par tous les navigateurs : conversion possible ensuite.',
    )
  }
  return { duration, metadata, thumbnail: frame?.thumbnail ?? null, notes, title: text(general?.Title) ?? text(general?.Movie) }
}

async function analyzeAudio(file: File) {
  const [tracks, id3] = await Promise.all([probe(file), readId3(file).catch(() => null)])
  const general = tracks.find((track) => track['@type'] === 'General')
  const audio = tracks.find((track) => track['@type'] === 'Audio')
  const menus = tracks.filter((track) => track['@type'] === 'Menu')
  const duration = number(general?.Duration) || (await audioDuration(file))

  const cover = text(general?.Cover_Data)
  const coverBlob = cover ? base64ToBlob(cover.split(' / ')[0]) : null
  const coverThumb = coverBlob ? await imageThumbnail(coverBlob, 512) : null

  // MP4 chapters (M4B audiobooks) are exposed by MediaInfo as "_00_12_34_567": "Title" entries,
  // in one of the Menu tracks (a file often has two: the QuickTime chapter track and the list).
  const chapters: Array<{ title: string; start: number }> = []
  for (const menu of menus) {
    const extra = (menu.extra ?? {}) as Record<string, unknown>
    for (const [key, value] of Object.entries({ ...menu, ...extra })) {
      const match = key.match(/^_?(\d{2})_(\d{2})_(\d{2})_(\d{3})$/)
      if (!match) continue
      const start = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4]) / 1000
      if (chapters.some((chapter) => Math.abs(chapter.start - start) < 0.001)) continue
      chapters.push({ title: String(value).replace(/^[a-z]{2}:/, '').trim() || `Chapitre ${chapters.length + 1}`, start })
    }
  }
  chapters.sort((a, b) => a.start - b.start)

  // ID3 values first: MediaInfo garbles the accents of ISO-8859-1 tags (see id3.ts).
  const fromName = parseTrackName(file.name)
  const title = id3?.title ?? text(general?.Track) ?? text(general?.Title) ?? fromName.title
  const artist = id3?.artist ?? text(general?.Performer) ?? fromName.artist
  const genre = id3?.genre ?? text(general?.Genre)
  return {
    duration,
    title,
    thumbnail: coverThumb?.thumbnail ?? null,
    metadata: {
      duration: Math.round(duration),
      artist,
      subtitle: artist,
      album: id3?.album ?? text(general?.Album),
      albumArtist: id3?.albumArtist ?? text(general?.Album_Performer) ?? text(general?.['Album/Performer']),
      trackNumber: id3?.track ?? number(general?.Track_Position) ?? fromName.trackNumber,
      discNumber: id3?.disc ?? number(general?.Part_Position),
      year: id3?.year ?? number(String(general?.Recorded_Date ?? general?.Released_Date ?? '').slice(0, 4)),
      genres: genre ? [genre] : [],
      author: artist,
      narrator: id3?.composer ?? text(general?.Composer) ?? null,
      chapters,
      technical: { container: text(general?.Format), audioCodec: text(audio?.Format), bitrate: number(general?.OverallBitRate) },
    },
  }
}

async function analyzePdf(file: File) {
  const task = await openPdfDocument(new Uint8Array(await file.arrayBuffer()))
  try {
    const pdf = await task.promise
    const page = await pdf.getPage(1)
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: 520 / base.width })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    await page.render({ canvas, viewport }).promise
    const thumbnail = await canvasToImage(canvas)
    releaseCanvas(canvas)
    const info = ((await pdf.getMetadata().catch(() => null))?.info ?? {}) as { Title?: unknown; Author?: unknown }
    return {
      thumbnail,
      title: text(info.Title),
      author: text(info.Author),
      metadata: { pageCount: pdf.numPages, aspectRatio: base.width / base.height },
    }
  } catch (error) {
    const name = (error as Error)?.name
    if (name === 'PasswordException') throw new AnalysisError('Ce PDF est protégé par un mot de passe.')
    throw new AnalysisError('Ce PDF semble endommagé et ne peut pas être lu.')
  } finally {
    void task.destroy()
  }
}

function unzipEntries(file: File, wanted: (name: string) => boolean): Promise<Unzipped> {
  return file.arrayBuffer().then(
    (buffer) =>
      new Promise((resolve, reject) =>
        unzip(new Uint8Array(buffer), { filter: (entry) => wanted(entry.name) }, (error, data) => (error ? reject(error) : resolve(data))),
      ),
  )
}

async function analyzeEpub(file: File) {
  const decoder = new TextDecoder()
  const container = await unzipEntries(file, (name) => name === 'META-INF/container.xml')
  const containerXml = container['META-INF/container.xml']
  if (!containerXml) throw new AnalysisError('Ce fichier EPUB est incomplet (container.xml absent).')
  const opfPath = new DOMParser()
    .parseFromString(decoder.decode(containerXml), 'application/xml')
    .querySelector('rootfile')
    ?.getAttribute('full-path')
  if (!opfPath) throw new AnalysisError('Ce fichier EPUB est incomplet.')
  const opfFiles = await unzipEntries(file, (name) => name === opfPath)
  const opf = new DOMParser().parseFromString(decoder.decode(opfFiles[opfPath]), 'application/xml')
  const meta = (tag: string) => opf.getElementsByTagNameNS('*', tag)[0]?.textContent?.trim() || null

  const items = [...opf.getElementsByTagNameNS('*', 'item')]
  const coverId = [...opf.getElementsByTagNameNS('*', 'meta')].find((entry) => entry.getAttribute('name') === 'cover')?.getAttribute('content')
  const coverItem =
    items.find((item) => (item.getAttribute('properties') ?? '').split(/\s+/).includes('cover-image')) ??
    items.find((item) => coverId && item.getAttribute('id') === coverId)
  let thumbnail: Blob | null = null
  const href = coverItem?.getAttribute('href')
  if (href) {
    const folder = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : ''
    const coverPath = decodeURIComponent(new URL(href, `https://epub.invalid/${folder}`).pathname.slice(1))
    const coverFiles = await unzipEntries(file, (name) => name === coverPath)
    if (coverFiles[coverPath]) thumbnail = (await imageThumbnail(new Blob([coverFiles[coverPath] as BlobPart]), 520))?.thumbnail ?? null
  }
  return {
    thumbnail,
    title: meta('title'),
    author: meta('creator'),
    metadata: { description: meta('description'), year: number(meta('date')?.slice(0, 4)) },
  }
}

async function analyzePhoto(file: File, format: FormatId) {
  const [thumb, exif] = await Promise.all([
    imageThumbnail(file),
    import('exifr')
      .then((module) => module.default.parse(file, ['DateTimeOriginal', 'CreateDate', 'Make', 'Model']))
      .catch(() => null) as Promise<Record<string, unknown> | null>,
  ])
  const taken = exif?.DateTimeOriginal ?? exif?.CreateDate
  const camera = [text(exif?.Make), text(exif?.Model)].filter(Boolean).join(' ') || null
  const notes = !thumb && format === 'heic' ? ['HEIC : affiché par Safari ; ailleurs, téléchargement de l’original.'] : []
  return {
    thumbnail: thumb?.thumbnail ?? null,
    notes,
    metadata: {
      ...(thumb ? { width: thumb.width, height: thumb.height, aspectRatio: thumb.width / thumb.height } : {}),
      takenAt: taken instanceof Date ? taken.getTime() : file.lastModified || null,
      camera,
    },
  }
}

// ── Subtitles dropped next to a video ─────────────────────────────────────

export async function readSubtitle(file: File): Promise<SubtitleUpload | null> {
  const bytes = await head(file)
  const format = sniffFormat(bytes, file.name)
  if (format !== 'srt' && format !== 'vtt') return null
  if (file.size > LIMITS.subtitleBytes) return null
  const raw = await file.text()
  const vtt = format === 'srt' ? srtToVtt(raw) : raw
  const language = subtitleLanguage(file.name)
  const id = `${language ?? 'st'}-${Math.random().toString(36).slice(2, 8)}`
  return { id, language: language ?? undefined, label: languageLabel(language), vtt: new Blob([vtt], { type: 'text/vtt' }) }
}

/** Subtitle files whose name starts with the video's base name (“Film.fr.srt” for “Film.mkv”). */
export function matchSubtitles(video: File, candidates: File[]): File[] {
  const base = baseName(video.name).toLowerCase()
  return candidates.filter((candidate) => baseName(candidate.name).toLowerCase().startsWith(base))
}

// ── Entry point ───────────────────────────────────────────────────────────

export async function analyzeMedia(file: File, preferred: MediaKind | null, subtitleFiles: File[] = []): Promise<MediaAnalysis> {
  if (file.size === 0) throw new AnalysisError('Ce fichier est vide.')
  if (file.size > LIMITS.maxFileBytes) throw new AnalysisError('Fichier trop volumineux (100 Go maximum).')
  const format = sniffFormat(await head(file), file.name)
  if (!format || FORMATS[format].family === 'subtitle') {
    throw new AnalysisError('Format non reconnu : ce fichier ne correspond à aucun type pris en charge.')
  }
  const family = FORMATS[format].family
  const mime = mimeForFormat(format, file.name)
  const print = fingerprint(file)
  const notes: string[] = []
  // The content decides, never the extension: say so when they disagree.
  const announced = formatFromExtension(file.name)
  if (announced && FORMATS[announced].family !== family) {
    notes.push(`Contenu réel : ${FORMATS[format].label}, et non ${FORMATS[announced].label} comme l’indique son nom. Il sera classé d’après son contenu.`)
  }
  let thumbnail: Blob | null = null
  let metadata: Record<string, unknown> = {}
  let title = cleanTitle(file.name)
  let detail: string | null = null
  let seriesTitle: string | null = null
  let duration = 0

  if (family === 'video') {
    const result = await analyzeVideo(file, format)
    duration = result.duration
    metadata = result.metadata
    thumbnail = result.thumbnail
    notes.push(...result.notes)
    title = result.title ?? title
  } else if (family === 'audio') {
    const result = await analyzeAudio(file)
    duration = result.duration
    metadata = result.metadata
    thumbnail = result.thumbnail
    title = result.title
    detail = (result.metadata.artist as string | null) ?? null
  } else if (format === 'pdf') {
    const result = await analyzePdf(file)
    thumbnail = result.thumbnail
    metadata = { ...result.metadata, author: result.author, subtitle: result.author }
    title = result.title ?? title
    detail = result.author
  } else if (format === 'epub') {
    const result = await analyzeEpub(file).catch((error: unknown) => {
      if (error instanceof AnalysisError) throw error
      throw new AnalysisError('Ce fichier EPUB ne peut pas être lu.')
    })
    thumbnail = result.thumbnail
    metadata = { ...result.metadata, author: result.author, subtitle: result.author }
    title = result.title ?? title
    detail = result.author
  } else if (family === 'image') {
    const result = await analyzePhoto(file, format)
    thumbnail = result.thumbnail
    metadata = result.metadata
    notes.push(...result.notes)
  }

  const kind = suggestKind(format, file.name, preferred, duration)
  if (kind === 'movie') {
    const parsed = parseMovieName(file.name)
    title = (metadata.title as string | undefined) ?? (title === cleanTitle(file.name) ? parsed.title : title)
    if (parsed.year && !metadata.year) metadata.year = parsed.year
  }
  if (kind === 'episode') {
    const parsed = parseEpisodeName(file.name)
    if (parsed) {
      seriesTitle = parsed.series
      title = parsed.title
      metadata.season = parsed.season
      metadata.episode = parsed.episode
      detail = `${parsed.series} · S${String(parsed.season).padStart(2, '0')}E${String(parsed.episode).padStart(2, '0')}`
    }
  }
  if (kind === 'score' && format !== 'pdf' && !metadata.pageCount) metadata.pageCount = 1

  const subtitles: SubtitleUpload[] = []
  if (family === 'video') {
    for (const subtitleFile of subtitleFiles) {
      const subtitle = await readSubtitle(subtitleFile).catch(() => null)
      if (subtitle) subtitles.push(subtitle)
    }
    if (subtitles.length) {
      const tracks = (metadata.tracks ?? {}) as { subtitles?: unknown[] }
      metadata.tracks = {
        ...tracks,
        subtitles: [
          ...(tracks.subtitles ?? []),
          ...subtitles.map((subtitle, index) => ({ id: subtitle.id, language: subtitle.language, label: subtitle.label, embedded: false, isDefault: index === 0 && subtitle.language === 'fr' })),
        ],
      }
    }
  }

  return {
    kind,
    format,
    mime,
    title: title.slice(0, LIMITS.titleLength),
    detail,
    metadata,
    thumbnail,
    subtitles,
    fingerprint: await print,
    notes,
    seriesTitle,
  }
}
