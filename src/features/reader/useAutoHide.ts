import { useCallback, useEffect, useRef, useState } from 'react'
import { useLatest } from '@/lib/hooks'

interface AutoHideOptions {
  /** Hide automatically after `delay` ms of inactivity. */
  enabled: boolean
  delay: number
  /** Keeps the controls visible (hovered, focused, popover open…). */
  pinned: boolean
}

/** Visibility of the reader controls: shown on activity, faded out when idle. */
export function useAutoHide({ enabled, delay, pinned }: AutoHideOptions) {
  const [shown, setShown] = useState(true)
  const [wasPinned, setWasPinned] = useState(pinned)
  // Once unpinned, the controls stay visible for a full delay before fading.
  if (wasPinned !== pinned) {
    setWasPinned(pinned)
    if (pinned) setShown(true)
  }
  const visible = shown || pinned
  const visibleRef = useLatest(visible)
  const timer = useRef(0)

  const arm = useCallback(() => {
    window.clearTimeout(timer.current)
    if (enabled && !pinned) timer.current = window.setTimeout(() => setShown(false), delay)
  }, [enabled, pinned, delay])

  const show = useCallback(() => {
    setShown(true)
    arm()
  }, [arm])

  const hide = useCallback(() => {
    window.clearTimeout(timer.current)
    setShown(false)
  }, [])

  const toggle = useCallback(() => {
    if (visibleRef.current) hide()
    else show()
  }, [hide, show, visibleRef])

  useEffect(() => {
    if (pinned) window.clearTimeout(timer.current)
    else if (visibleRef.current) arm()
  }, [pinned, arm, visibleRef])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  return { visible, visibleRef, show, hide, toggle }
}
