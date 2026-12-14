import { formatDuration, formatNumber } from '@/lib/format'

/**
 * Auto-scroll speed is expressed relative to the page height, so a given level
 * means the same musical pace on a phone, a tablet or a large screen, at any zoom.
 * Level 10 scrolls one page per minute; level 5, one page every two minutes.
 */
export const SECONDS_PER_PAGE_AT_LEVEL_1 = 600

export function secondsPerPage(level: number): number {
  return SECONDS_PER_PAGE_AT_LEVEL_1 / level
}

export function pixelsPerSecond(level: number, pageHeightPx: number): number {
  return (pageHeightPx * level) / SECONDS_PER_PAGE_AT_LEVEL_1
}

/** “1 min 40 par page” (approximate: pages differ in length). */
export function describeSpeed(level: number): string {
  return `${formatDuration(secondsPerPage(level))} par page`
}

export function formatSpeed(level: number): string {
  return formatNumber(level)
}
