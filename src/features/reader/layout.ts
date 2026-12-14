import type { FitMode } from '@/lib/storage/types'

export interface PageSize {
  width: number
  height: number
}

export interface LayoutMetrics {
  padTop: number
  padBottom: number
  padX: number
  gap: number
}

/** Space reserved around pages: room for the floating bars, tighter on phones. */
export function metricsFor(containerWidth: number): LayoutMetrics {
  return containerWidth < 640
    ? { padTop: 64, padBottom: 96, padX: 6, gap: 10 }
    : { padTop: 76, padBottom: 112, padX: 32, gap: 20 }
}

/** A point of the document expressed independently of the zoom level. */
export interface Anchor {
  index: number
  /** Horizontal position inside the page, in page units. */
  u: number
  /** Vertical position inside the page, in page units (0 → page height). */
  v: number
  /**
   * Extra offset in CSS pixels, for points in the margins or between pages:
   * those spaces keep their size whatever the zoom, so they must not be scaled.
   */
  dy: number
}

/**
 * Pure geometry of the vertical page stack. The same formulas drive the CSS
 * (through custom properties) and the scroll computations, so both always agree.
 */
export class PageLayout {
  readonly pages: readonly PageSize[]
  readonly metrics: LayoutMetrics
  /** Sum of the heights (page units) of the pages before index i. */
  readonly cumulative: readonly number[]
  readonly totalHeight: number
  readonly maxWidth: number
  readonly maxHeight: number

  constructor(pages: readonly PageSize[], metrics: LayoutMetrics) {
    this.pages = pages
    this.metrics = metrics
    const cumulative: number[] = []
    let total = 0
    for (const page of pages) {
      cumulative.push(total)
      total += page.height
    }
    this.cumulative = cumulative
    this.totalHeight = total
    this.maxWidth = Math.max(...pages.map((page) => page.width))
    this.maxHeight = Math.max(...pages.map((page) => page.height))
  }

  get count() {
    return this.pages.length
  }

  fitScale(mode: FitMode, containerWidth: number, containerHeight: number): number {
    const { padX, padTop, padBottom } = this.metrics
    const byWidth = Math.max(1, containerWidth - padX * 2) / this.maxWidth
    if (mode === 'width') return byWidth
    const byHeight = Math.max(1, containerHeight - padTop - padBottom) / this.maxHeight
    return Math.min(byWidth, byHeight)
  }

  pageTop(index: number, scale: number): number {
    return this.metrics.padTop + index * this.metrics.gap + this.cumulative[index] * scale
  }

  pageHeight(index: number, scale: number): number {
    return this.pages[index].height * scale
  }

  pageWidth(index: number, scale: number): number {
    return this.pages[index].width * scale
  }

  contentWidth(scale: number, containerWidth: number): number {
    return Math.max(containerWidth, this.maxWidth * scale + this.metrics.padX * 2)
  }

  contentHeight(scale: number): number {
    const { padTop, padBottom, gap } = this.metrics
    return padTop + padBottom + Math.max(0, this.count - 1) * gap + this.totalHeight * scale
  }

  pageLeft(index: number, scale: number, containerWidth: number): number {
    return (this.contentWidth(scale, containerWidth) - this.pageWidth(index, scale)) / 2
  }

  /** Index of the page displayed at vertical content position `y` (gaps belong to the page above). */
  indexAt(y: number, scale: number): number {
    let low = 0
    let high = this.count - 1
    while (low < high) {
      const mid = (low + high + 1) >> 1
      if (this.pageTop(mid, scale) <= y) low = mid
      else high = mid - 1
    }
    return low
  }

  anchorAt(x: number, y: number, scale: number, containerWidth: number): Anchor {
    let index = this.indexAt(y, scale)
    const top = this.pageTop(index, scale)
    const bottom = top + this.pageHeight(index, scale)
    let v: number
    let dy = 0
    if (y < top) {
      // Top margin, above the first page.
      v = 0
      dy = y - top
    } else if (y > bottom && index < this.count - 1) {
      // Gap between two pages: measured from the top of the next one.
      index += 1
      v = 0
      dy = y - this.pageTop(index, scale)
    } else if (y > bottom) {
      // Bottom margin, below the last page.
      v = this.pages[index].height
      dy = y - bottom
    } else {
      v = (y - top) / scale
    }
    return { index, u: (x - this.pageLeft(index, scale, containerWidth)) / scale, v, dy }
  }

  pointOf(anchor: Anchor, scale: number, containerWidth: number): { x: number; y: number } {
    return {
      x: this.pageLeft(anchor.index, scale, containerWidth) + anchor.u * scale,
      y: this.pageTop(anchor.index, scale) + anchor.v * scale + anchor.dy,
    }
  }
}

export const MIN_ZOOM = 0.5
export const MAX_ZOOM = 4
const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.85, 1, 1.15, 1.3, 1.5, 1.75, 2, 2.5, 3, 4]

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
}

export function nextZoomStep(zoom: number, direction: 1 | -1): number {
  if (direction > 0) return ZOOM_STEPS.find((step) => step > zoom + 0.01) ?? MAX_ZOOM
  return [...ZOOM_STEPS].reverse().find((step) => step < zoom - 0.01) ?? MIN_ZOOM
}
