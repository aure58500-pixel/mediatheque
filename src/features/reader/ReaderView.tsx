import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { useReducedMotion } from 'motion/react'
import { INVERTED_FILTER, useInvertedPages } from '@/features/scores/usePageAppearance'
import { cn } from '@/lib/cn'
import { useReaderPersistence } from '@/lib/data/scores'
import { isTypingTarget, useLatest } from '@/lib/hooks'
import { useSettings } from '@/lib/settings/hooks'
import { clampSpeed, SPEED_STEP } from '@/lib/settings/store'
import type { FitMode, ReadingState, Score } from '@/lib/storage/types'
import { clampZoom, metricsFor, nextZoomStep, PageLayout, MAX_ZOOM, MIN_ZOOM, type Anchor } from './layout'
import { PageView } from './PageView'
import {
  CountdownOverlay,
  ReaderBottomBar,
  ReaderTopBar,
  ResumeHint,
  type PinHandlers,
  type ReaderPopover,
} from './ReaderChrome'
import { DisplayPanel, PageJumpPanel, SpeedPanel } from './ReaderPopovers'
import { RenderScheduler } from './renderScheduler'
import { ShortcutsDialog } from './ShortcutsDialog'
import { pixelsPerSecond } from './speed'
import { useAutoHide } from './useAutoHide'
import { useFullscreen } from './useFullscreen'
import type { ReaderDocument } from './useReaderDocument'
import { useWakeLock } from './useWakeLock'

/** Fraction of the viewport height used to decide which page is “current”. */
const READING_LINE = 0.35

export interface ReaderInitialState {
  reading: ReadingState | null
  fitMode: FitMode
  zoom: number
  speed: number
}

interface ReaderViewProps {
  score: Score
  document: ReaderDocument
  initial: ReaderInitialState
  thumbnailUrl: string | null
  onBack: () => void
}

interface Applied {
  scale: number
  width: number
  layout: PageLayout
}

type GestureEvent = Event & { scale: number; clientX: number; clientY: number }

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export function ReaderView({ score, document: doc, initial, thumbnailUrl, onBack }: ReaderViewProps) {
  const prefs = useSettings((settings) => settings.reader)
  const inverted = useInvertedPages()
  const reducedMotion = useReducedMotion()
  const { saveReading, saveSpeed } = useReaderPersistence()

  const rootRef = useRef<HTMLDivElement>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const progressRef = useRef<HTMLDivElement>(null)

  const pageCount = doc.pages.length
  const initialPage = Math.min(initial.reading?.page ?? 0, pageCount - 1)

  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  const [fitMode, setFitMode] = useState<FitMode>(initial.fitMode)
  const [zoom, setZoom] = useState(() => clampZoom(initial.zoom))
  const [speed, setSpeed] = useState(() => clampSpeed(initial.speed))
  const [playing, setPlaying] = useState(false)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [currentPage, setCurrentPage] = useState(initialPage)
  const [range, setRange] = useState<[number, number]>([Math.max(0, initialPage - 1), initialPage + 1])
  const [popover, setPopover] = useState<ReaderPopover | null>(null)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  // “Resumed at page N” hint, only when the score did not reopen at its very top.
  const [resumePage, setResumePage] = useState<number | null>(() => {
    const reading = initial.reading
    return reading && reading.page < pageCount && (reading.page > 0 || reading.offset > 0.05) ? reading.page : null
  })
  const [hovering, setHovering] = useState(false)
  const [keyboardFocus, setKeyboardFocus] = useState(false)

  const compact = size ? size.width < 640 : window.innerWidth < 640
  const metrics = useMemo(() => metricsFor(compact ? 0 : 1024), [compact])
  const layout = useMemo(() => new PageLayout(doc.pages, metrics), [doc.pages, metrics])
  const fitScale = size ? layout.fitScale(fitMode, size.width, size.height) : 0
  const scale = fitScale * zoom
  const scheduler = useMemo(() => new RenderScheduler(2), [])
  const fullscreen = useFullscreen(rootRef)
  useWakeLock(prefs.keepAwake)

  const controls = useAutoHide({
    enabled: prefs.autoHideControls,
    delay: prefs.autoHideDelay * 1000,
    pinned: hovering || keyboardFocus || popover !== null || shortcutsOpen || countdown !== null,
  })

  // Imperative state shared with event handlers registered once.
  const applied = useRef<Applied | null>(null)
  const pendingAnchor = useRef<{ x: number; y: number } | null>(null)
  const gesture = useRef(false)
  const holdUntil = useRef(0)
  const currentRef = useRef(initialPage)
  const latestReading = useRef<ReadingState | null>(null)
  const live = useLatest({ zoom, fitMode, speed, fitScale })
  /** Scroll position where the score reopened, to hide the “resumed” hint once the reader moves on. */
  const resumedAt = useRef<number | null>(null)

  // ── Measurements ────────────────────────────────────────────────────────

  useLayoutEffect(() => {
    const element = scrollerRef.current
    if (!element) return
    const measure = () =>
      setSize((previous) =>
        previous && previous.width === element.clientWidth && previous.height === element.clientHeight
          ? previous
          : { width: element.clientWidth, height: element.clientHeight },
      )
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // ── Reading position ────────────────────────────────────────────────────

  const captureReading = useCallback((): ReadingState | null => {
    const element = scrollerRef.current
    const current = applied.current
    if (!element || !current) return null
    const index = current.layout.indexAt(element.scrollTop, current.scale)
    const offset =
      (element.scrollTop - current.layout.pageTop(index, current.scale)) / current.layout.pageHeight(index, current.scale)
    return {
      page: index,
      offset: Math.round(clamp(offset, -1, 1) * 10_000) / 10_000,
      zoom: Math.round(live.current.zoom * 1000) / 1000,
      fitMode: live.current.fitMode,
      updatedAt: Date.now(),
    }
  }, [live])

  const lastSavedKey = useRef('')
  const saveTimer = useRef(0)

  const flushSave = useCallback(() => {
    window.clearTimeout(saveTimer.current)
    const reading = latestReading.current
    if (!reading) return
    const key = `${reading.page}:${reading.offset}:${reading.zoom}:${reading.fitMode}`
    if (key === lastSavedKey.current) return
    lastSavedKey.current = key
    void saveReading(score.id, reading)
  }, [saveReading, score.id])

  const scheduleSave = useCallback(() => {
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(flushSave, 800)
  }, [flushSave])

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushSave()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flushSave)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', flushSave)
      flushSave()
    }
  }, [flushSave])

  // ── Scroll synchronisation ──────────────────────────────────────────────

  const syncFromScroll = useCallback(() => {
    const element = scrollerRef.current
    const current = applied.current
    if (!element || !current) return
    const { scale: s, layout: l } = current
    const top = element.scrollTop
    const viewport = element.clientHeight
    const max = element.scrollHeight - viewport
    const page = max > 0 && top >= max - 2 ? l.count - 1 : l.indexAt(top + viewport * READING_LINE, s)
    currentRef.current = page
    setCurrentPage(page)
    const start = l.indexAt(top - viewport * 0.5, s)
    const end = l.indexAt(top + viewport * 1.5, s)
    setRange((previous) => (previous[0] === start && previous[1] === end ? previous : [start, end]))
    scheduler.setFocus(page)
    if (progressRef.current) {
      progressRef.current.style.transform = `scaleX(${max > 0 ? clamp(top / max, 0, 1) : 1})`
    }
    if (resumedAt.current !== null && Math.abs(top - resumedAt.current) > viewport / 2) {
      resumedAt.current = null
      setResumePage(null)
    }
    latestReading.current = captureReading()
  }, [scheduler, captureReading])

  useEffect(() => {
    const element = scrollerRef.current
    if (!element) return
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        syncFromScroll()
        scheduleSave()
      })
    }
    element.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      element.removeEventListener('scroll', onScroll)
      cancelAnimationFrame(frame)
    }
  }, [syncFromScroll, scheduleSave])

  // ── Applying the scale (zoom, fit mode, resize, first layout) ───────────

  useLayoutEffect(() => {
    const element = scrollerRef.current
    const content = contentRef.current
    if (!element || !content || !size || !scale) return
    const previous = applied.current
    if (previous && Math.abs(previous.scale - scale) < 1e-6 && previous.width === size.width && previous.layout === layout) {
      return
    }

    let left: number
    let top: number
    if (!previous) {
      content.style.setProperty('--s', String(scale))
      const reading = initial.reading
      if (reading && reading.page < layout.count) {
        top = layout.pageTop(reading.page, scale) + reading.offset * layout.pageHeight(reading.page, scale)
        resumedAt.current = top
      } else {
        top = 0
      }
      left = Math.max(0, (layout.contentWidth(scale, size.width) - size.width) / 2)
    } else {
      // Keep the same point of the score under the anchor (centre for zoom, top for resize).
      const point = pendingAnchor.current ?? { x: 0, y: 0 }
      const anchor = previous.layout.anchorAt(
        element.scrollLeft + point.x,
        element.scrollTop + point.y,
        previous.scale,
        previous.width,
      )
      content.style.setProperty('--s', String(scale))
      const next = layout.pointOf(anchor, scale, size.width)
      left = next.x - point.x
      top = next.y - point.y
    }
    pendingAnchor.current = null
    applied.current = { scale, width: size.width, layout }
    element.scrollLeft = left
    element.scrollTop = top
    // The browser may clamp the position: remember the real one.
    if (!previous && resumedAt.current !== null) resumedAt.current = element.scrollTop
    syncFromScroll()
  }, [scale, size, layout, initial.reading, syncFromScroll])

  // ── Navigation ──────────────────────────────────────────────────────────

  const alignOffset = useCallback(() => (controls.visibleRef.current ? 64 : 12), [controls.visibleRef])

  const scrollToY = useCallback(
    (top: number) => {
      const element = scrollerRef.current
      if (!element) return
      const target = Math.max(0, Math.min(top, element.scrollHeight - element.clientHeight))
      // Short moves glide; long jumps (first/last page in a songbook) are instant.
      const far = Math.abs(target - element.scrollTop) > element.clientHeight * 2
      holdUntil.current = performance.now() + (far ? 150 : 700)
      element.scrollTo({ top: target, behavior: reducedMotion || far ? 'auto' : 'smooth' })
    },
    [reducedMotion],
  )

  const goToPage = useCallback(
    (index: number) => {
      const current = applied.current
      if (!current) return
      const page = clamp(index, 0, current.layout.count - 1)
      scrollToY(page === 0 ? 0 : current.layout.pageTop(page, current.scale) - alignOffset())
    },
    [scrollToY, alignOffset],
  )

  /** Moves by one screen, stopping at the next page start: no bar is ever skipped. */
  const advance = useCallback(
    (direction: 1 | -1) => {
      const element = scrollerRef.current
      const current = applied.current
      if (!element || !current) return
      const { layout: l, scale: s } = current
      const top = element.scrollTop
      const step = element.clientHeight * (controls.visibleRef.current ? 0.72 : 0.85)
      const offset = alignOffset()
      if (direction > 0) {
        let boundary = Number.POSITIVE_INFINITY
        for (let index = 1; index < l.count; index++) {
          const start = l.pageTop(index, s) - offset
          if (start > top + 2) {
            boundary = start
            break
          }
        }
        scrollToY(Math.min(boundary, top + step))
      } else {
        let boundary = Number.NEGATIVE_INFINITY
        for (let index = l.count - 1; index >= 0; index--) {
          const start = index === 0 ? 0 : l.pageTop(index, s) - offset
          if (start < top - 2) {
            boundary = start
            break
          }
        }
        scrollToY(Math.max(boundary, top - step))
      }
    },
    [scrollToY, alignOffset, controls.visibleRef],
  )

  const goToEnd = useCallback(() => {
    const element = scrollerRef.current
    if (element) scrollToY(element.scrollHeight)
  }, [scrollToY])

  // ── Zoom ────────────────────────────────────────────────────────────────

  const zoomTo = useCallback((next: number) => {
    const element = scrollerRef.current
    if (!element) return
    pendingAnchor.current = { x: element.clientWidth / 2, y: element.clientHeight * READING_LINE }
    setZoom(clampZoom(next))
  }, [])

  const zoomIn = useCallback(() => zoomTo(nextZoomStep(live.current.zoom, 1)), [zoomTo, live])
  const zoomOut = useCallback(() => zoomTo(nextZoomStep(live.current.zoom, -1)), [zoomTo, live])
  const zoomReset = useCallback(() => zoomTo(1), [zoomTo])

  const changeFitMode = useCallback((mode: FitMode) => {
    pendingAnchor.current = { x: 0, y: 0 }
    setFitMode(mode)
    setZoom(1)
  }, [])

  // Pinch (touch), ctrl/⌘ + wheel or trackpad pinch (desktop), Safari gesture events.
  useEffect(() => {
    const element = scrollerRef.current
    const content = contentRef.current
    if (!element || !content) return
    const touchDevice = 'ontouchstart' in window

    const viewportPoint = (clientX: number, clientY: number) => {
      const rect = element.getBoundingClientRect()
      return { x: clientX - rect.left, y: clientY - rect.top }
    }
    const anchorAt = (point: { x: number; y: number }): Anchor | null => {
      const current = applied.current
      if (!current) return null
      return current.layout.anchorAt(element.scrollLeft + point.x, element.scrollTop + point.y, current.scale, current.width)
    }
    const limit = (value: number) => {
      const base = live.current.fitScale
      return clamp(value, base * MIN_ZOOM, base * MAX_ZOOM)
    }
    const applyLive = (value: number, anchor: Anchor, point: { x: number; y: number }) => {
      const current = applied.current
      if (!current) return
      content.style.setProperty('--s', String(value))
      applied.current = { ...current, scale: value }
      const next = current.layout.pointOf(anchor, value, current.width)
      element.scrollLeft = next.x - point.x
      element.scrollTop = next.y - point.y
    }
    const commit = () => {
      gesture.current = false
      const current = applied.current
      const base = live.current.fitScale
      if (current && base) setZoom(clampZoom(current.scale / base))
      holdUntil.current = performance.now() + 300
    }

    let pinch: { distance: number; scale: number; anchor: Anchor } | null = null
    const distance = (touches: TouchList) =>
      Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY)
    const middle = (touches: TouchList) =>
      viewportPoint((touches[0].clientX + touches[1].clientX) / 2, (touches[0].clientY + touches[1].clientY) / 2)

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 2 || !applied.current) return
      event.preventDefault()
      const anchor = anchorAt(middle(event.touches))
      if (!anchor) return
      gesture.current = true
      pinch = { distance: distance(event.touches), scale: applied.current.scale, anchor }
    }
    const onTouchMove = (event: TouchEvent) => {
      if (!pinch || event.touches.length !== 2) return
      event.preventDefault()
      applyLive(limit((pinch.scale * distance(event.touches)) / pinch.distance), pinch.anchor, middle(event.touches))
    }
    const onTouchEnd = (event: TouchEvent) => {
      if (pinch && event.touches.length < 2) {
        pinch = null
        commit()
      }
    }

    let wheelTimer = 0
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const current = applied.current
      if (!current) return
      const point = viewportPoint(event.clientX, event.clientY)
      const anchor = anchorAt(point)
      if (!anchor) return
      gesture.current = true
      const unit = event.deltaMode === 1 ? 0.05 : 0.0075
      const factor = clamp(Math.exp(-event.deltaY * unit), 0.8, 1.25)
      applyLive(limit(current.scale * factor), anchor, point)
      window.clearTimeout(wheelTimer)
      wheelTimer = window.setTimeout(commit, 180)
    }

    let safari: { scale: number; anchor: Anchor } | null = null
    const onGestureStart = (event: Event) => {
      event.preventDefault()
      if (touchDevice || !applied.current) return
      const gestureEvent = event as GestureEvent
      const anchor = anchorAt(viewportPoint(gestureEvent.clientX, gestureEvent.clientY))
      if (!anchor) return
      gesture.current = true
      safari = { scale: applied.current.scale, anchor }
    }
    const onGestureChange = (event: Event) => {
      event.preventDefault()
      if (!safari) return
      const gestureEvent = event as GestureEvent
      applyLive(limit(safari.scale * gestureEvent.scale), safari.anchor, viewportPoint(gestureEvent.clientX, gestureEvent.clientY))
    }
    const onGestureEnd = (event: Event) => {
      event.preventDefault()
      if (!safari) return
      safari = null
      commit()
    }

    element.addEventListener('touchstart', onTouchStart, { passive: false })
    element.addEventListener('touchmove', onTouchMove, { passive: false })
    element.addEventListener('touchend', onTouchEnd)
    element.addEventListener('touchcancel', onTouchEnd)
    element.addEventListener('wheel', onWheel, { passive: false })
    element.addEventListener('gesturestart', onGestureStart)
    element.addEventListener('gesturechange', onGestureChange)
    element.addEventListener('gestureend', onGestureEnd)
    return () => {
      window.clearTimeout(wheelTimer)
      element.removeEventListener('touchstart', onTouchStart)
      element.removeEventListener('touchmove', onTouchMove)
      element.removeEventListener('touchend', onTouchEnd)
      element.removeEventListener('touchcancel', onTouchEnd)
      element.removeEventListener('wheel', onWheel)
      element.removeEventListener('gesturestart', onGestureStart)
      element.removeEventListener('gesturechange', onGestureChange)
      element.removeEventListener('gestureend', onGestureEnd)
    }
  }, [live])

  // ── Auto-scroll ─────────────────────────────────────────────────────────

  const showControls = controls.show
  const showControlsRef = useLatest(showControls)

  useEffect(() => {
    if (!playing) return
    const element = scrollerRef.current
    if (!element) return
    let frame = 0
    let last = performance.now()
    let position = element.scrollTop

    const tick = (now: number) => {
      const elapsed = Math.min(0.1, (now - last) / 1000)
      last = now
      const actual = element.scrollTop
      const current = applied.current
      if (!current || gesture.current || now < holdUntil.current || Math.abs(actual - position) > 1.5) {
        // The musician moved the score: continue from where it is now.
        position = actual
      } else {
        const pageHeight = current.layout.pageHeight(currentRef.current, current.scale)
        position += pixelsPerSecond(live.current.speed, pageHeight) * elapsed
        const max = element.scrollHeight - element.clientHeight
        if (position >= max - 0.5) {
          element.scrollTop = max
          setPlaying(false)
          showControlsRef.current()
          return
        }
        element.scrollTop = position
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)

    // Pause the motion while a finger or the wheel is moving the score.
    const hold = () => {
      holdUntil.current = performance.now() + 600
    }
    const touching = () => {
      holdUntil.current = Number.POSITIVE_INFINITY
    }
    element.addEventListener('wheel', hold, { passive: true })
    element.addEventListener('touchstart', touching, { passive: true })
    element.addEventListener('touchend', hold, { passive: true })
    element.addEventListener('touchcancel', hold, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      element.removeEventListener('wheel', hold)
      element.removeEventListener('touchstart', touching)
      element.removeEventListener('touchend', hold)
      element.removeEventListener('touchcancel', hold)
      holdUntil.current = 0
    }
  }, [playing, live, showControlsRef])

  // 3… 2… 1… then the score starts moving.
  useEffect(() => {
    if (countdown === null) return
    const timer = window.setTimeout(() => {
      if (countdown <= 1) {
        setCountdown(null)
        setPlaying(true)
      } else {
        setCountdown(countdown - 1)
      }
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [countdown])

  const togglePlay = useCallback(() => {
    if (countdown !== null) {
      setCountdown(null)
      return
    }
    if (playing) {
      setPlaying(false)
      showControls()
      return
    }
    const element = scrollerRef.current
    // At the end of the score, start again from the top.
    if (element && element.scrollTop >= element.scrollHeight - element.clientHeight - 2) element.scrollTop = 0
    setResumePage(null)
    if (prefs.countdown > 0) setCountdown(prefs.countdown)
    else setPlaying(true)
    showControls()
  }, [countdown, playing, prefs.countdown, showControls])

  const speedSaveTimer = useRef(0)
  const changeSpeed = useCallback(
    (next: number) => {
      const value = clampSpeed(next)
      setSpeed(value)
      window.clearTimeout(speedSaveTimer.current)
      speedSaveTimer.current = window.setTimeout(() => void saveSpeed(score.id, value), 600)
    },
    [saveSpeed, score.id],
  )
  useEffect(() => () => window.clearTimeout(speedSaveTimer.current), [])

  // ── Keyboard ────────────────────────────────────────────────────────────

  const handlers = useLatest({
    togglePlay,
    advance,
    goToPage,
    goToEnd,
    zoomIn,
    zoomOut,
    zoomReset,
    faster: () => changeSpeed(live.current.speed + SPEED_STEP),
    slower: () => changeSpeed(live.current.speed - SPEED_STEP),
    toggleFullscreen: fullscreen.supported ? fullscreen.toggle : null,
    showShortcuts: () => setShortcutsOpen(true),
  })

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return
      const target = event.target as HTMLElement | null
      if (isTypingTarget(target) || target?.closest('[role="dialog"], [role="alertdialog"], [role="menu"]')) return
      const h = handlers.current
      const zeroKey = event.key === '0' || event.code === 'Digit0' || event.code === 'Numpad0'

      if (event.ctrlKey || event.metaKey) {
        if (event.altKey) return
        if (event.key === '+' || event.key === '=') h.zoomIn()
        else if (event.key === '-' || event.key === '_') h.zoomOut()
        else if (zeroKey) h.zoomReset()
        else return
        event.preventDefault()
        return
      }
      if (event.altKey) return

      switch (event.key) {
        case ' ':
          h.togglePlay()
          break
        case 'ArrowDown':
          if (event.shiftKey) h.slower()
          else h.advance(1)
          break
        case 'ArrowUp':
          if (event.shiftKey) h.faster()
          else h.advance(-1)
          break
        case 'ArrowRight':
        case 'PageDown':
          h.advance(1)
          break
        case 'ArrowLeft':
        case 'PageUp':
          h.advance(-1)
          break
        case 'Home':
          h.goToPage(0)
          break
        case 'End':
          h.goToEnd()
          break
        case '+':
        case '=':
          h.zoomIn()
          break
        case '-':
        case '_':
          h.zoomOut()
          break
        case 'f':
        case 'F':
          if (!h.toggleFullscreen) return
          h.toggleFullscreen()
          break
        case '?':
          h.showShortcuts()
          break
        default:
          if (!zeroKey) return
          h.zoomReset()
      }
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handlers])

  // ── Pointer: tap to toggle controls, mouse movement to reveal them ──────

  const tap = useRef<{ x: number; y: number; time: number; top: number } | null>(null)
  const pointers = useRef(0)

  const onPointerDown = (event: ReactPointerEvent) => {
    pointers.current += 1
    if (event.pointerType === 'mouse' || pointers.current > 1) {
      tap.current = null
      return
    }
    tap.current = {
      x: event.clientX,
      y: event.clientY,
      time: event.timeStamp,
      top: scrollerRef.current?.scrollTop ?? 0,
    }
  }
  const onPointerUp = (event: ReactPointerEvent) => {
    pointers.current = Math.max(0, pointers.current - 1)
    const start = tap.current
    tap.current = null
    if (!start || event.pointerType === 'mouse' || gesture.current) return
    const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10
    const scrolled = Math.abs((scrollerRef.current?.scrollTop ?? 0) - start.top) > 2
    if (!moved && !scrolled && event.timeStamp - start.time < 350) controls.toggle()
  }
  const onPointerCancel = () => {
    pointers.current = Math.max(0, pointers.current - 1)
    tap.current = null
  }

  const pin = useMemo<PinHandlers>(
    () => ({
      onPointerEnter: (event) => {
        if (event.pointerType === 'mouse') setHovering(true)
      },
      onPointerLeave: (event) => {
        if (event.pointerType === 'mouse') setHovering(false)
      },
      onFocusCapture: (event: FocusEvent) => {
        if ((event.target as HTMLElement).matches?.(':focus-visible')) setKeyboardFocus(true)
      },
      onBlurCapture: (event: FocusEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setKeyboardFocus(false)
      },
    }),
    [],
  )

  // Hide the resume hint after a few seconds.
  useEffect(() => {
    if (resumePage === null) return
    const timer = window.setTimeout(() => setResumePage(null), 6000)
    return () => window.clearTimeout(timer)
  }, [resumePage])

  // ── Render ──────────────────────────────────────────────────────────────

  const contentStyle = {
    '--pad-top': metrics.padTop,
    '--pad-bottom': metrics.padBottom,
    '--padx': metrics.padX,
    '--gap': metrics.gap,
    '--n': pageCount,
    '--total-h': layout.totalHeight,
    '--maxw': layout.maxWidth,
  } as CSSProperties

  const filter = inverted ? INVERTED_FILTER : undefined
  const ready = scale > 0

  return (
    <div
      ref={rootRef}
      className="fixed inset-0 overflow-hidden bg-backdrop text-fg"
      onPointerMove={(event) => {
        if (event.pointerType === 'mouse') controls.show()
      }}
    >
      <div
        ref={scrollerRef}
        tabIndex={-1}
        role="region"
        aria-label={`Partition « ${score.title} »`}
        className={cn(
          'reader-scroller absolute inset-0 overflow-auto overscroll-contain outline-none',
          !controls.visible && 'cursor-none',
        )}
        style={{ touchAction: 'pan-x pan-y' }}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        <div ref={contentRef} className="reader-content" style={contentStyle}>
          {ready &&
            doc.pages.map((pageSize, index) => (
              <PageView
                key={index}
                index={index}
                size={pageSize}
                cumulative={layout.cumulative[index]}
                document={doc}
                scale={scale}
                active={index >= range[0] && index <= range[1]}
                scheduler={scheduler}
                filter={filter}
                placeholderUrl={index === 0 ? thumbnailUrl : null}
                pageCount={pageCount}
              />
            ))}
        </div>
      </div>

      <ReaderTopBar
        visible={controls.visible}
        score={score}
        progressRef={progressRef}
        onBack={onBack}
        fullscreen={fullscreen}
        onShowShortcuts={() => setShortcutsOpen(true)}
        popover={popover}
        onPopoverChange={setPopover}
        pin={pin}
        displayPanel={
          <DisplayPanel
            fitMode={fitMode}
            onFitModeChange={changeFitMode}
            zoom={zoom}
            onZoomIn={zoomIn}
            onZoomOut={zoomOut}
            onZoomReset={zoomReset}
          />
        }
      />

      <ResumeHint
        page={controls.visible ? resumePage : null}
        onRestart={() => {
          setResumePage(null)
          goToPage(0)
        }}
        onDismiss={() => setResumePage(null)}
      />

      <CountdownOverlay value={countdown} />

      <ReaderBottomBar
        visible={controls.visible}
        page={currentPage}
        pageCount={pageCount}
        onPreviousPage={() => goToPage(currentPage - 1)}
        onNextPage={() => goToPage(currentPage + 1)}
        zoom={zoom}
        onZoomIn={zoomIn}
        onZoomOut={zoomOut}
        onZoomReset={zoomReset}
        speed={speed}
        onSlower={() => changeSpeed(speed - SPEED_STEP)}
        onFaster={() => changeSpeed(speed + SPEED_STEP)}
        playing={playing}
        countdown={countdown}
        onTogglePlay={togglePlay}
        popover={popover}
        onPopoverChange={setPopover}
        pin={pin}
        speedPanel={<SpeedPanel speed={speed} onSpeedChange={changeSpeed} />}
        pagePanel={
          <PageJumpPanel
            current={currentPage}
            count={pageCount}
            onJump={(index) => {
              setPopover(null)
              goToPage(index)
            }}
          />
        }
      />

      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    </div>
  )
}
