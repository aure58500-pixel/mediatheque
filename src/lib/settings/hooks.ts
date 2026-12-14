import { useEffect, useSyncExternalStore } from 'react'
import { getSettings, subscribeSettings, type Settings } from './store'

export function useSettings(): Settings
export function useSettings<T>(selector: (settings: Settings) => T): T
export function useSettings<T>(selector?: (settings: Settings) => T): T | Settings {
  const settings = useSyncExternalStore(subscribeSettings, getSettings, getSettings)
  return selector ? selector(settings) : settings
}

const darkQuery = () => window.matchMedia('(prefers-color-scheme: dark)')

function subscribeSystemTheme(callback: () => void) {
  const query = darkQuery()
  query.addEventListener('change', callback)
  return () => query.removeEventListener('change', callback)
}

function getSystemDark() {
  return darkQuery().matches
}

/** The theme actually displayed, after resolving “system”. */
export function useResolvedTheme(): 'light' | 'dark' {
  const preference = useSettings((settings) => settings.theme)
  const systemDark = useSyncExternalStore(subscribeSystemTheme, getSystemDark, () => false)
  if (preference === 'system') return systemDark ? 'dark' : 'light'
  return preference
}

/** Mirrors the resolved theme on <html> (class, color-scheme and browser chrome colour). */
export function useApplyTheme() {
  const theme = useResolvedTheme()
  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', theme === 'dark')
    root.style.colorScheme = theme
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'dark' ? '#000000' : '#ffffff')
  }, [theme])
}
