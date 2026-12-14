const LOCALE = 'fr-FR'

/** Non-breaking space: keeps “12 Mo” or “3 pages” on the same line. */
export const NBSP = '\u00a0'

const decimal = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 })
const dateShort = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' })
const dateLong = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' })
const relative = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' })

export const collator = new Intl.Collator(LOCALE, { sensitivity: 'base', numeric: true })

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 o'
  const units = ['o', 'Ko', 'Mo', 'Go', 'To']
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const value = bytes / 1024 ** exponent
  return `${exponent === 0 ? Math.round(value) : decimal.format(value)}${NBSP}${units[exponent]}`
}

export function formatNumber(value: number): string {
  return decimal.format(value)
}

export function formatPages(count: number): string {
  return `${count}${NBSP}page${count > 1 ? 's' : ''}`
}

export function formatScoreCount(count: number): string {
  return `${count}${NBSP}partition${count > 1 ? 's' : ''}`
}

export function formatDate(timestamp: number): string {
  return dateShort.format(timestamp)
}

export function formatLongDate(timestamp: number): string {
  const text = dateLong.format(timestamp)
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** “Il y a 3 jours”, “Hier”, “À l’instant”… */
export function formatRelative(timestamp: number, now = Date.now()): string {
  const seconds = Math.round((timestamp - now) / 1000)
  const abs = Math.abs(seconds)
  if (abs < 45) return 'À l’instant'
  const minutes = Math.round(seconds / 60)
  if (Math.abs(minutes) < 60) return capitalize(relative.format(minutes, 'minute'))
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return capitalize(relative.format(hours, 'hour'))
  const days = Math.round(hours / 24)
  if (Math.abs(days) < 7) return capitalize(relative.format(days, 'day'))
  return formatDate(timestamp)
}

/** Seconds → “45 s”, “1 min 20”, “2 min”. */
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.round(totalSeconds)
  if (seconds < 60) return `${seconds}${NBSP}s`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return rest === 0 ? `${minutes}${NBSP}min` : `${minutes}${NBSP}min${NBSP}${String(rest).padStart(2, '0')}`
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Player clock: “4:05”, “1:02:33”. */
export function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = String(seconds % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}

/** Running time: “1 h 52”, “45 min”. */
export function formatRuntime(totalSeconds: number): string {
  const minutes = Math.round(totalSeconds / 60)
  if (minutes < 60) return `${minutes}${NBSP}min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest === 0 ? `${hours}${NBSP}h` : `${hours}${NBSP}h${NBSP}${String(rest).padStart(2, '0')}`
}

/** Transfer speed: “8,4 Mo/s”. */
export function formatTransferRate(bytesPerSecond: number): string {
  return `${formatBytes(bytesPerSecond)}/s`
}
