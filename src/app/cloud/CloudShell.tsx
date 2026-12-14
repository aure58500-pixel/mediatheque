import { FolderClosed, House, LayoutGrid, Plus, Search, Settings, Star, Trash2, type LucideIcon } from 'lucide-react'
import { m } from 'motion/react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, ScrollRestoration, useLocation, useMatch, useResolvedPath } from 'react-router'
import { Logo, LogoMark } from '@/components/Logo'
import { Button } from '@/components/ui/Button'
import { Tooltip } from '@/components/ui/Tooltip'
import { DialogsProvider } from '@/features/dialogs/DialogsProvider'
import { MediaImportProvider } from '@/features/media-import/MediaImportProvider'
import { MiniPlayer } from '@/features/player/MiniPlayer'
import { PlayerProvider } from '@/features/player/PlayerProvider'
import { useMediaImport } from '@/features/media-import/context'
import { cn } from '@/lib/cn'
import { useCloud } from '@/lib/cloud/context'
import { APP_NAME } from '@/lib/config'
import { useMediaQuery } from '@/lib/hooks'
import { KINDS, KIND_ORDER } from '@/lib/media/kinds'

interface Item {
  to: string
  label: string
  icon: LucideIcon
  end?: boolean
}

const TOP: Item[] = [
  { to: '/', label: 'Accueil', icon: House, end: true },
  { to: '/recherche', label: 'Recherche', icon: Search },
]
const MEDIA: Item[] = KIND_ORDER.map((kind) => ({ to: KINDS[kind].route, label: KINDS[kind].label, icon: KINDS[kind].icon }))
const BOTTOM: Item[] = [
  { to: '/favoris', label: 'Favoris', icon: Star },
  { to: '/collections', label: 'Collections', icon: FolderClosed },
  { to: '/corbeille', label: 'Corbeille', icon: Trash2 },
]
const SETTINGS: Item = { to: '/parametres', label: 'Paramètres', icon: Settings }

function SideLink({ item, tooltip }: { item: Item; tooltip: boolean }) {
  const Icon = item.icon
  const { pathname } = useResolvedPath(item.to)
  const active = useMatch({ path: pathname, end: item.end ?? false }) !== null
  return (
    <Tooltip label={item.label} side="right" disabled={!tooltip}>
      <Link
        to={item.to}
        aria-label={item.label}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'relative flex h-11 items-center justify-center gap-3 rounded-[10px] text-[14px] transition-colors duration-150 lg:h-9 lg:justify-start lg:px-2.5',
          active ? 'font-medium text-fg' : 'text-fg-2 hover:bg-subtle hover:text-fg',
        )}
      >
        {active && <m.span layoutId="cloud-sidebar-active" className="absolute inset-0 rounded-[10px] bg-muted/70 dark:bg-muted" transition={{ type: 'spring', bounce: 0.1, duration: 0.4 }} />}
        <Icon size={18} strokeWidth={active ? 1.75 : 1.5} className="relative shrink-0" />
        <span className="relative hidden flex-1 truncate lg:inline">{item.label}</span>
      </Link>
    </Tooltip>
  )
}

function Avatar({ className }: { className?: string }) {
  const { user } = useCloud()
  const initial = (user.displayName ?? user.email ?? '?').charAt(0).toUpperCase()
  return user.photoURL ? (
    <img src={user.photoURL} alt="" referrerPolicy="no-referrer" className={cn('size-7 rounded-full object-cover', className)} />
  ) : (
    <span className={cn('flex size-7 items-center justify-center rounded-full bg-fg text-[12px] font-semibold text-canvas', className)}>{initial}</span>
  )
}

function Sidebar() {
  const { browseFiles } = useMediaImport()
  const wide = useMediaQuery('(min-width: 1024px)')
  const { user } = useCloud()
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[72px] flex-col border-r border-line bg-surface md:flex lg:w-[248px]">
      <div className="flex h-16 shrink-0 items-center justify-center px-5 lg:justify-start">
        <NavLink to="/" aria-label={`${APP_NAME} — accueil`} className="rounded-lg">
          <Logo className="hidden lg:inline-flex" />
          <LogoMark className="lg:hidden" />
        </NavLink>
      </div>
      <div className="px-3 pt-2 pb-4 lg:px-4">
        <Tooltip label="Importer" side="right" disabled={wide}>
          <Button onClick={() => browseFiles(null)} aria-label="Importer des fichiers" className="w-full max-lg:size-12 max-lg:rounded-xl max-lg:px-0 lg:h-10">
            <Plus size={18} strokeWidth={1.75} />
            <span className="hidden lg:inline">Importer</span>
          </Button>
        </Tooltip>
      </div>
      <nav aria-label="Navigation principale" className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-3 lg:px-4">
        <ul className="space-y-0.5">
          {TOP.map((item) => (
            <li key={item.to}>
              <SideLink item={item} tooltip={!wide} />
            </li>
          ))}
        </ul>
        <p className="mt-5 mb-1.5 hidden px-2.5 text-[11px] font-medium tracking-[0.04em] text-fg-3 uppercase lg:block">Médiathèque</p>
        <div className="my-3 h-px bg-line lg:hidden" aria-hidden />
        <ul className="space-y-0.5">
          {MEDIA.map((item) => (
            <li key={item.to}>
              <SideLink item={item} tooltip={!wide} />
            </li>
          ))}
        </ul>
        <div className="my-3 h-px bg-line" aria-hidden />
        <ul className="space-y-0.5">
          {BOTTOM.map((item) => (
            <li key={item.to}>
              <SideLink item={item} tooltip={!wide} />
            </li>
          ))}
        </ul>
        <div className="mt-auto pt-3">
          <SideLink item={SETTINGS} tooltip={!wide} />
          <div className="mt-2 hidden items-center gap-2.5 rounded-[10px] px-2.5 py-2 lg:flex">
            <Avatar />
            <span className="min-w-0 truncate text-[13px] text-fg-2">{user.email}</span>
          </div>
        </div>
      </nav>
    </aside>
  )
}

function MobileTopBar() {
  const { browseFiles } = useMediaImport()
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  return (
    <header className={cn('glass pt-safe sticky top-0 z-30 border-b transition-colors duration-200 md:hidden', scrolled ? 'border-line' : 'border-transparent')}>
      <div className="flex h-14 items-center justify-between px-5">
        <NavLink to="/" aria-label={`${APP_NAME} — accueil`} className="rounded-lg">
          <Logo />
        </NavLink>
        <div className="flex items-center gap-2">
          <Link to="/parametres" aria-label="Paramètres et compte" className="rounded-full">
            <Avatar className="size-8" />
          </Link>
          <button
            type="button"
            onClick={() => browseFiles(null)}
            aria-label="Importer des fichiers"
            className="flex size-10 items-center justify-center rounded-full bg-fg text-canvas transition-transform duration-150 active:scale-95"
          >
            <Plus size={20} strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </header>
  )
}

const TABS: Item[] = [
  { to: '/', label: 'Accueil', icon: House, end: true },
  { to: '/mediatheque', label: 'Médiathèque', icon: LayoutGrid },
  { to: '/recherche', label: 'Recherche', icon: Search },
  { to: '/favoris', label: 'Favoris', icon: Star },
  { to: '/parametres', label: 'Réglages', icon: Settings },
]

function MobileTabBar() {
  return (
    <nav aria-label="Navigation principale" className="glass pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line md:hidden">
      <ul className="mx-auto flex h-16 max-w-lg items-stretch justify-around px-1">
        {TABS.map((item) => {
          const Icon = item.icon
          return (
            <li key={item.to} className="flex flex-1">
              <NavLink
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn('flex flex-1 flex-col items-center justify-center gap-1 rounded-xl text-[10.5px] font-medium transition-colors duration-150 active:bg-subtle', isActive ? 'text-fg' : 'text-fg-3')
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon size={22} strokeWidth={isActive ? 1.75 : 1.5} />
                    <span>{item.label}</span>
                  </>
                )}
              </NavLink>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

/** Phones: every category from a single tab. */
export function LibraryHubPage() {
  return (
    <div className="space-y-8">
      <h1 className="text-[28px] font-semibold tracking-[-0.025em]">Médiathèque</h1>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[...MEDIA, ...BOTTOM].map((item) => {
          const Icon = item.icon
          return (
            <li key={item.to}>
              <Link to={item.to} className="flex h-24 flex-col justify-between rounded-2xl bg-surface p-4 ring-1 ring-line ring-inset active:bg-subtle">
                <Icon size={20} strokeWidth={1.5} className="text-fg-2" />
                <span className="text-[15px] font-medium">{item.label}</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Providers that need the router (navigation from dialogs, players, imports). */
export function CloudRootLayout() {
  return (
    <DialogsProvider>
      <PlayerProvider>
        <MediaImportProvider>
          <Outlet />
          <MiniPlayer />
          <ScrollRestoration />
        </MediaImportProvider>
      </PlayerProvider>
    </DialogsProvider>
  )
}

export function CloudShell() {
  const { pathname } = useLocation()
  return (
    <div className="min-h-dvh">
      <a href="#contenu" className="sr-only z-50 rounded-lg bg-fg px-4 py-2 text-sm text-canvas focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Aller au contenu
      </a>
      <Sidebar />
      <MobileTopBar />
      <div className="md:pl-[72px] lg:pl-[248px]">
        <m.main
          id="contenu"
          key={pathname}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto w-full max-w-[1400px] px-5 pt-4 pb-44 sm:px-8 sm:pt-8 md:pt-12 md:pb-32 lg:px-12"
        >
          <Outlet />
        </m.main>
      </div>
      <MobileTabBar />
    </div>
  )
}
