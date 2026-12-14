import { useResolvedTheme, useSettings } from '@/lib/settings/hooks'

/** True when score pages should be shown with inverted colours (dark theme + preference). */
export function useInvertedPages(): boolean {
  const theme = useResolvedTheme()
  const darkPages = useSettings((settings) => settings.reader.darkPages)
  return theme === 'dark' && darkPages === 'inverted'
}

/** CSS filter applied to page renders and thumbnails in inverted mode. */
export const INVERTED_FILTER = 'invert(0.9) contrast(1.05)'
