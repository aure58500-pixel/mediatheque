import type { FitMode } from '@/lib/storage/types'

export type ThemePreference = 'light' | 'dark' | 'system'
export type LibraryView = 'grid' | 'list'
export type SortKey = 'added' | 'opened' | 'title' | 'artist' | 'pages'
export type PageAppearance = 'original' | 'inverted'

export interface ReaderPreferences {
  /** Default auto-scroll speed (1–30). Level 10 ≈ one page per minute. */
  defaultSpeed: number
  fitMode: FitMode
  /** How score pages look while the dark theme is active. */
  darkPages: PageAppearance
  autoHideControls: boolean
  /** Inactivity delay before the controls fade out, in seconds. */
  autoHideDelay: number
  resumePosition: boolean
  keepAwake: boolean
  /** Countdown before auto-scroll starts, in seconds (0 = none). */
  countdown: number
}

export interface Settings {
  theme: ThemePreference
  libraryView: LibraryView
  librarySort: SortKey
  reader: ReaderPreferences
}

export const SPEED_MIN = 1
export const SPEED_MAX = 30
export const SPEED_STEP = 0.5
export const AUTO_HIDE_DELAYS = [2, 3, 5, 8] as const
export const COUNTDOWNS = [0, 3, 5, 10] as const

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  libraryView: 'grid',
  librarySort: 'added',
  reader: {
    defaultSpeed: 6,
    fitMode: 'width',
    darkPages: 'original',
    autoHideControls: true,
    autoHideDelay: 3,
    resumePosition: true,
    keepAwake: true,
    countdown: 0,
  },
}

const STORAGE_KEY = 'portee:settings'

type Listener = () => void

let current: Settings = load()
const listeners = new Set<Listener>()

export function getSettings(): Settings {
  return current
}

export function subscribeSettings(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function updateSettings(patch: Partial<Omit<Settings, 'reader'>> & { reader?: Partial<ReaderPreferences> }) {
  const next = sanitize({
    ...current,
    ...patch,
    reader: { ...current.reader, ...patch.reader },
  })
  setCurrent(next)
  persist(next)
}

export function resetSettings() {
  setCurrent(DEFAULT_SETTINGS)
  persist(DEFAULT_SETTINGS)
}

/** Applies settings received from another device (cloud mode). */
export function replaceSettings(value: unknown) {
  const next = sanitize(value)
  if (JSON.stringify(next) === JSON.stringify(current)) return
  setCurrent(next)
  persist(next)
}

export function clampSpeed(value: number): number {
  const stepped = Math.round(value / SPEED_STEP) * SPEED_STEP
  return Math.min(SPEED_MAX, Math.max(SPEED_MIN, stepped))
}

function setCurrent(next: Settings) {
  current = next
  listeners.forEach((listener) => listener())
}

function persist(settings: Settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Storage may be full or disabled: settings then only last for the session.
  }
}

function load(): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? sanitize(JSON.parse(raw)) : DEFAULT_SETTINGS
  } catch {
    return DEFAULT_SETTINGS
  }
}

// Keep several open tabs in sync.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) setCurrent(load())
  })
}

/** Accepts anything (old versions, hand-edited values) and returns valid settings. */
function sanitize(value: unknown): Settings {
  const input = isRecord(value) ? value : {}
  const reader = isRecord(input.reader) ? input.reader : {}
  const defaults = DEFAULT_SETTINGS.reader

  return {
    theme: oneOf(input.theme, ['light', 'dark', 'system'], DEFAULT_SETTINGS.theme),
    libraryView: oneOf(input.libraryView, ['grid', 'list'], DEFAULT_SETTINGS.libraryView),
    librarySort: oneOf(input.librarySort, ['added', 'opened', 'title', 'artist', 'pages'], DEFAULT_SETTINGS.librarySort),
    reader: {
      defaultSpeed: typeof reader.defaultSpeed === 'number' ? clampSpeed(reader.defaultSpeed) : defaults.defaultSpeed,
      fitMode: oneOf(reader.fitMode, ['width', 'page'], defaults.fitMode),
      darkPages: oneOf(reader.darkPages, ['original', 'inverted'], defaults.darkPages),
      autoHideControls: typeof reader.autoHideControls === 'boolean' ? reader.autoHideControls : defaults.autoHideControls,
      autoHideDelay: oneOf(reader.autoHideDelay, AUTO_HIDE_DELAYS, defaults.autoHideDelay),
      resumePosition: typeof reader.resumePosition === 'boolean' ? reader.resumePosition : defaults.resumePosition,
      keepAwake: typeof reader.keepAwake === 'boolean' ? reader.keepAwake : defaults.keepAwake,
      countdown: oneOf(reader.countdown, COUNTDOWNS, defaults.countdown),
    },
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function oneOf<T>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback
}
