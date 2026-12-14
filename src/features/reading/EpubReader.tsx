/**
 * EPUB reader (epub.js): paginated, adjustable text size, light / sepia /
 * dark themes, table of contents, bookmarks and synchronised position (CFI).
 * Scripts embedded in books never run (sandboxed frame without scripts).
 */
import type { Book, Location, NavItem, Rendition } from 'epubjs'
import { Bookmark, BookmarkCheck, ChevronLeft, ChevronRight, List, Minus, Plus, Type } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { IconButton } from '@/components/ui/Button'
import { ProgressBar, Spinner } from '@/components/ui/Feedback'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/Popover'
import { ReaderFrame, ReaderMessage } from '@/features/reader/ReaderPage'
import { cn } from '@/lib/cn'
import { fetchObject } from '@/lib/cloud/files'
import { useCloud } from '@/lib/cloud/context'
import { useProgressSaver } from '@/lib/media/hooks'
import type { MediaItem } from '@/lib/media/types'
import { useSettings } from '@/lib/settings/hooks'

type Theme = 'light' | 'sepia' | 'dark'

const THEMES: Record<Theme, { body: Record<string, string>; frame: string }> = {
  light: { body: { color: '#111111', background: '#ffffff' }, frame: 'bg-white' },
  sepia: { body: { color: '#3b2f22', background: '#f6efe2' }, frame: 'bg-[#f6efe2]' },
  dark: { body: { color: '#e6e6e6', background: '#0b0b0b' }, frame: 'bg-[#0b0b0b]' },
}

const PREFS_KEY = 'portee:epub'

function readPrefs(): { size: number; theme: Theme | null } {
  try {
    return { size: 100, theme: null, ...(JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as object) }
  } catch {
    return { size: 100, theme: null }
  }
}

export function EpubReader({ item, onBack }: { item: MediaItem; onBack: () => void }) {
  const { repo } = useCloud()
  const appTheme = useSettings((settings) => settings.theme)
  const viewer = useRef<HTMLDivElement>(null)
  const bookRef = useRef<Book | null>(null)
  const rendition = useRef<Rendition | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [download, setDownload] = useState(0)
  const [toc, setToc] = useState<NavItem[]>([])
  const [percent, setPercent] = useState<number | null>(item.progress?.position ?? null)
  const [chapter, setChapter] = useState<string>('')
  const [cfi, setCfi] = useState<string | null>(item.progress?.location ?? null)
  // Position to reopen at, read once: later progress updates must not reload the book.
  const [startAt] = useState(() => item.progress?.location ?? undefined)
  const [prefs, setPrefs] = useState(readPrefs)
  const { save } = useProgressSaver(item.id)
  const dark = appTheme === 'dark' || (appTheme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  const theme: Theme = prefs.theme ?? (dark ? 'dark' : 'light')

  useEffect(() => {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  }, [prefs])

  useEffect(() => {
    let cancelled = false
    let book: Book | null = null
    void (async () => {
      try {
        const [{ default: ePub }, blob] = await Promise.all([
          import('epubjs'),
          fetchObject(item.storagePath, { onProgress: (loaded, total) => total && setDownload(loaded / total) }),
        ])
        if (cancelled || !viewer.current) return
        book = ePub(await blob.arrayBuffer())
        bookRef.current = book
        const view = book.renderTo(viewer.current, {
          width: '100%',
          height: '100%',
          flow: 'paginated',
          spread: 'auto',
          allowScriptedContent: false,
        } as Parameters<Book['renderTo']>[1])
        rendition.current = view
        for (const [name, value] of Object.entries(THEMES)) view.themes.register(name, { body: { ...value.body, 'line-height': '1.6' } })
        await view.display(startAt)
        if (cancelled) return
        setState('ready')

        const navigation = await book.loaded.navigation
        setToc(navigation.toc)

        // Page positions (percentages) are computed once, then cached on the device.
        const cacheKey = `portee:epub-locations:${item.id}`
        const cached = localStorage.getItem(cacheKey)
        if (cached) book.locations.load(cached)
        else {
          await book.locations.generate(1600)
          try {
            localStorage.setItem(cacheKey, book.locations.save())
          } catch {
            // Storage full: the positions will be computed again next time.
          }
        }
        const location = view.currentLocation() as unknown as Location | undefined
        if (location?.start) setPercent(Math.round(book.locations.percentageFromCfi(location.start.cfi) * 100))
      } catch {
        if (!cancelled) setState('error')
      }
    })()
    return () => {
      cancelled = true
      rendition.current?.destroy()
      book?.destroy()
    }
  }, [item.id, item.storagePath, startAt])

  useEffect(() => {
    const view = rendition.current
    if (!view || state !== 'ready') return
    view.themes.select(theme)
    view.themes.fontSize(`${prefs.size}%`)
  }, [prefs.size, state, theme])

  useEffect(() => {
    const view = rendition.current
    if (!view || state !== 'ready') return
    const onRelocated = (location: Location) => {
      const book = bookRef.current
      const position = book?.locations.length() ? Math.round(book.locations.percentageFromCfi(location.start.cfi) * 100) : (percent ?? 0)
      setPercent(position)
      setCfi(location.start.cfi)
      const href = location.start.href
      const entry = toc.find((navItem) => href && navItem.href.split('#')[0].endsWith(href.split('#')[0]))
      if (entry) setChapter(entry.label.trim())
      save({ position, duration: 100, location: location.start.cfi, completed: Boolean(location.atEnd) })
    }
    view.on('relocated', onRelocated)
    // Keyboard and swipe inside the book frame.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight' || event.key === 'PageDown' || event.key === ' ') void view.next()
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') void view.prev()
    }
    view.on('keyup', onKey)
    window.addEventListener('keyup', onKey)
    let startX = 0
    const onTouchStart = (event: TouchEvent) => (startX = event.changedTouches[0].screenX)
    const onTouchEnd = (event: TouchEvent) => {
      const delta = event.changedTouches[0].screenX - startX
      if (Math.abs(delta) > 50) void (delta < 0 ? view.next() : view.prev())
    }
    view.on('touchstart', onTouchStart)
    view.on('touchend', onTouchEnd)
    return () => {
      view.off('relocated', onRelocated)
      view.off('keyup', onKey)
      view.off('touchstart', onTouchStart)
      view.off('touchend', onTouchEnd)
      window.removeEventListener('keyup', onKey)
    }
  }, [percent, save, state, toc])

  const bookmarks = useMemo(() => item.bookmarks ?? [], [item.bookmarks])
  const marked = cfi !== null && bookmarks.some((entry) => entry.position === cfi)

  const toggleBookmark = useCallback(() => {
    if (!cfi) return
    const next = marked
      ? bookmarks.filter((entry) => entry.position !== cfi)
      : [...bookmarks, { id: crypto.randomUUID(), label: chapter || `${percent ?? 0} %`, position: cfi, createdAt: Date.now() }]
    void repo.updateMedia(item.id, { bookmarks: next.slice(-1000) }).then(() => toast.success(marked ? 'Marque-page retiré' : 'Marque-page ajouté'))
  }, [bookmarks, cfi, chapter, item.id, marked, percent, repo])

  if (state === 'error') {
    return (
      <ReaderFrame onBack={onBack} title={item.title}>
        <ReaderMessage title="Lecture impossible" message="Ce livre EPUB ne peut pas être ouvert. Il est peut-être endommagé ou protégé (DRM)." />
      </ReaderFrame>
    )
  }

  return (
    <div className={cn('fixed inset-0 z-[60] flex flex-col', THEMES[theme].frame, theme === 'dark' ? 'text-white' : 'text-black')}>
      <header className="pt-safe shrink-0">
        <div className="flex h-14 items-center gap-1 px-2 sm:px-3">
          <IconButton label="Retour" onClick={onBack} icon={<ChevronLeft size={22} strokeWidth={1.5} />} className="text-current hover:bg-black/5 dark:hover:bg-white/10" />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[15px] font-semibold">{item.title}</h1>
            <p className="truncate text-[12px] opacity-60">{chapter || item.author || ''}</p>
          </div>
          <Popover>
            <PopoverTrigger asChild>
              <IconButton label="Table des matières" icon={<List size={19} strokeWidth={1.5} />} className="text-current" />
            </PopoverTrigger>
            <PopoverContent align="end" className="max-h-[70dvh] w-80 overflow-y-auto p-1">
              {toc.length === 0 && <p className="p-3 text-sm text-fg-2">Pas de table des matières.</p>}
              {toc.map((entry) => (
                <button key={entry.id} type="button" onClick={() => void rendition.current?.display(entry.href)} className="block w-full truncate rounded-lg px-3 py-2 text-left text-sm hover:bg-subtle">
                  {entry.label.trim()}
                </button>
              ))}
              {bookmarks.length > 0 && <p className="px-3 pt-3 pb-1 text-[11px] font-medium tracking-[0.04em] text-fg-3 uppercase">Marque-pages</p>}
              {bookmarks.map((entry) => (
                <button key={entry.id} type="button" onClick={() => void rendition.current?.display(String(entry.position))} className="block w-full truncate rounded-lg px-3 py-2 text-left text-sm hover:bg-subtle">
                  {entry.label}
                </button>
              ))}
            </PopoverContent>
          </Popover>
          <Popover>
            <PopoverTrigger asChild>
              <IconButton label="Affichage du texte" icon={<Type size={19} strokeWidth={1.5} />} className="text-current" />
            </PopoverTrigger>
            <PopoverContent align="end" className="w-64 p-4">
              <p className="text-[13px] font-medium text-fg-2">Taille du texte</p>
              <div className="mt-2 flex items-center gap-3">
                <IconButton label="Réduire le texte" size="sm" onClick={() => setPrefs((value) => ({ ...value, size: Math.max(70, value.size - 10) }))} icon={<Minus size={16} />} />
                <span className="flex-1 text-center text-sm tabular">{prefs.size} %</span>
                <IconButton label="Agrandir le texte" size="sm" onClick={() => setPrefs((value) => ({ ...value, size: Math.min(200, value.size + 10) }))} icon={<Plus size={16} />} />
              </div>
              <p className="mt-4 text-[13px] font-medium text-fg-2">Thème</p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {(['light', 'sepia', 'dark'] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setPrefs((current) => ({ ...current, theme: value }))}
                    className={cn('h-10 rounded-lg text-[13px] ring-1 ring-line-strong', theme === value && 'ring-2 ring-fg')}
                    style={{ background: THEMES[value].body.background, color: THEMES[value].body.color }}
                  >
                    {value === 'light' ? 'Clair' : value === 'sepia' ? 'Sépia' : 'Sombre'}
                  </button>
                ))}
              </div>
            </PopoverContent>
          </Popover>
          <IconButton
            label={marked ? 'Retirer le marque-page' : 'Ajouter un marque-page'}
            onClick={toggleBookmark}
            icon={marked ? <BookmarkCheck size={19} strokeWidth={1.5} /> : <Bookmark size={19} strokeWidth={1.5} />}
            className="text-current"
          />
        </div>
      </header>
      <div className="relative min-h-0 flex-1">
        {state === 'loading' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4">
            <Spinner label="Ouverture du livre" />
            {download > 0 && download < 1 && <ProgressBar value={download} label="Téléchargement du livre" className="w-40" />}
          </div>
        )}
        <div ref={viewer} className="mx-auto h-full max-w-5xl px-2 sm:px-10" />
        <button type="button" aria-label="Page précédente" onClick={() => void rendition.current?.prev()} className="absolute inset-y-0 left-0 hidden w-12 items-center justify-center opacity-40 hover:opacity-90 sm:flex">
          <ChevronLeft size={28} strokeWidth={1.25} />
        </button>
        <button type="button" aria-label="Page suivante" onClick={() => void rendition.current?.next()} className="absolute inset-y-0 right-0 hidden w-12 items-center justify-center opacity-40 hover:opacity-90 sm:flex">
          <ChevronRight size={28} strokeWidth={1.25} />
        </button>
      </div>
      <footer className="pb-safe shrink-0 px-6 py-3">
        <div className="mx-auto flex max-w-xl items-center gap-3 text-[12px] opacity-70">
          <div className="h-[3px] flex-1 overflow-hidden rounded-full bg-current/15">
            <div className="h-full rounded-full bg-current" style={{ width: `${percent ?? 0}%` }} />
          </div>
          <span className="tabular">{percent === null ? '…' : `${percent} %`}</span>
        </div>
      </footer>
    </div>
  )
}
