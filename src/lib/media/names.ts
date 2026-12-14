/**
 * Title suggestions from file names, used when a file carries no metadata
 * (“The.Matrix.1999.1080p.mkv”, “Dark - S01E03 - Passé.mp4”, “Artiste - Titre.mp3”).
 */

const NOISE =
  /\b(2160p|1080p|720p|576p|480p|4k|uhd|hdr10?|dv|dolby|vision|bluray|blu-ray|brrip|bdrip|webrip|web-dl|webdl|web|hdtv|dvdrip|remux|x264|x265|h264|h265|hevc|avc|aac|ac3|eac3|dts|truehd|atmos|10bit|8bit|multi|vostfr|vff|vfq|vf|french|truefrench|subfrench|proper|repack|extended|unrated|imax)\b.*$/i

function clean(text: string): string {
  return text
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[._]+/g, ' ')
    .replace(/\s*\[[^\]]*\]\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const capitalize = (text: string) => (text ? text.charAt(0).toLocaleUpperCase('fr') + text.slice(1) : text)

export function baseName(fileName: string): string {
  return fileName.replace(/\.[a-z0-9]{1,5}$/i, '')
}

/** “Le Film (2010)”, “Le.Film.2010.1080p…” → { title, year }. */
export function parseMovieName(fileName: string): { title: string; year: number | null } {
  const text = clean(fileName)
  const match = text.match(/^(.*?)[\s(]+((?:19|20)\d{2})\)?(?:\s|$)/)
  if (match && match[1].trim().length > 0) {
    return { title: capitalize(match[1].replace(NOISE, '').trim()), year: Number(match[2]) }
  }
  return { title: capitalize(text.replace(NOISE, '').trim() || text), year: null }
}

/** “Série S01E02 Titre”, “Série - 1x02 - Titre” → series, season, episode and episode title. */
export function parseEpisodeName(fileName: string): { series: string; season: number; episode: number; title: string } | null {
  const text = clean(fileName)
  const match = text.match(/^(.*?)[\s-]*(?:s(\d{1,2})\s*e(\d{1,3})|(\d{1,2})x(\d{2,3}))(?:[\s-]+(.*))?$/i)
  if (!match) return null
  const series = capitalize(match[1].replace(/[\s-]+$/, '').trim())
  if (!series) return null
  const season = Number(match[2] ?? match[4])
  const episode = Number(match[3] ?? match[5])
  const title = (match[6] ?? '').replace(NOISE, '').trim()
  return { series, season, episode, title: title ? capitalize(title) : `Épisode ${episode}` }
}

/** “01 - Artiste - Titre.mp3” → { artist, title, trackNumber }. */
export function parseTrackName(fileName: string): { title: string; artist: string | null; trackNumber: number | null } {
  let text = clean(fileName)
  let trackNumber: number | null = null
  const numbered = text.match(/^(\d{1,3})[\s.-]+(.*)$/)
  if (numbered) {
    trackNumber = Number(numbered[1])
    text = numbered[2]
  }
  const parts = text.split(/\s+-\s+/)
  if (parts.length >= 2) return { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim(), trackNumber }
  return { title: capitalize(text), artist: null, trackNumber }
}

export function cleanTitle(fileName: string): string {
  return capitalize(clean(fileName)) || fileName
}

/** Language code from a subtitle file name (“Film.fr.srt”, “Film.French.vtt”). */
export function subtitleLanguage(fileName: string): string | null {
  const parts = baseName(fileName).toLowerCase().split(/[._ -]/)
  const last = parts.at(-1) ?? ''
  const names: Record<string, string> = {
    french: 'fr',
    francais: 'fr',
    français: 'fr',
    english: 'en',
    anglais: 'en',
    spanish: 'es',
    espanol: 'es',
    german: 'de',
    deutsch: 'de',
    italian: 'it',
    italiano: 'it',
    portuguese: 'pt',
    japanese: 'ja',
  }
  if (names[last]) return names[last]
  if (/^[a-z]{2}$/.test(last) && parts.length > 1) return last
  if (/^[a-z]{2}-[a-z]{2}$/.test(last)) return last.slice(0, 2)
  return null
}

const LANGUAGE_LABELS: Record<string, string> = {
  fr: 'Français',
  en: 'Anglais',
  es: 'Espagnol',
  de: 'Allemand',
  it: 'Italien',
  pt: 'Portugais',
  ja: 'Japonais',
  nl: 'Néerlandais',
  ko: 'Coréen',
  zh: 'Chinois',
}

export function languageLabel(code: string | null | undefined): string {
  if (!code) return 'Langue inconnue'
  const short = code.slice(0, 2).toLowerCase()
  if (LANGUAGE_LABELS[short]) return LANGUAGE_LABELS[short]
  try {
    return capitalize(new Intl.DisplayNames(['fr'], { type: 'language' }).of(short) ?? code)
  } catch {
    return code
  }
}

/** Converts SubRip (.srt) subtitles to WebVTT, the only format browsers read. */
export function srtToVtt(srt: string): string {
  const body = srt
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2')
    .trim()
  return `WEBVTT\n\n${body}\n`
}
