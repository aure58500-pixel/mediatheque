import { useCallback, useEffect, useState, type RefObject } from 'react'

type WebkitDocument = Document & {
  webkitFullscreenEnabled?: boolean
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => Promise<void> | void
}
type WebkitElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void }

const doc = () => document as WebkitDocument

function currentFullscreenElement(): Element | null {
  return document.fullscreenElement ?? doc().webkitFullscreenElement ?? null
}

/** Element fullscreen, with Safari prefixes. iPhone does not support it: `supported` is then false. */
export function useFullscreen(ref: RefObject<HTMLElement | null>) {
  const supported =
    typeof document !== 'undefined' && Boolean(document.fullscreenEnabled || doc().webkitFullscreenEnabled)
  const [active, setActive] = useState(() => currentFullscreenElement() !== null)

  useEffect(() => {
    const onChange = () => setActive(currentFullscreenElement() !== null)
    document.addEventListener('fullscreenchange', onChange)
    document.addEventListener('webkitfullscreenchange', onChange)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      document.removeEventListener('webkitfullscreenchange', onChange)
    }
  }, [])

  // Leave fullscreen when the reader is closed.
  useEffect(
    () => () => {
      if (currentFullscreenElement()) void exit()
    },
    [],
  )

  const toggle = useCallback(async () => {
    try {
      if (currentFullscreenElement()) {
        await exit()
        return
      }
      const element = ref.current as WebkitElement | null
      if (!element) return
      if (element.requestFullscreen) await element.requestFullscreen({ navigationUI: 'hide' })
      else await element.webkitRequestFullscreen?.()
    } catch {
      // Refused by the browser (e.g. not triggered by a user gesture): nothing to do.
    }
  }, [ref])

  return { supported, active, toggle }
}

async function exit() {
  if (document.exitFullscreen) await document.exitFullscreen()
  else await doc().webkitExitFullscreen?.()
}
