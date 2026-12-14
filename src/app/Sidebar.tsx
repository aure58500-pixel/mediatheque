import { Plus } from 'lucide-react'
import { m } from 'motion/react'
import { Link, NavLink, useMatch, useResolvedPath } from 'react-router'
import { Logo, LogoMark } from '@/components/Logo'
import { APP_NAME } from '@/lib/config'
import { Button } from '@/components/ui/Button'
import { Tooltip } from '@/components/ui/Tooltip'
import { useImport } from '@/features/import/context'
import { cn } from '@/lib/cn'
import { useCollections } from '@/lib/data/collections'
import { useScores } from '@/lib/data/scores'
import { useMediaQuery } from '@/lib/hooks'
import type { Score } from '@/lib/storage/types'
import { MAIN_NAV, SETTINGS_NAV, type NavItem } from './navigation'

const countScores = (scores: Score[]) => ({
  total: scores.length,
  favorites: scores.filter((score) => score.favoritedAt !== null).length,
})

/**
 * Desktop: full sidebar (≥ 1024 px). Tablet: icon rail (768–1023 px).
 * Phones use the bottom tab bar instead.
 */
export function Sidebar() {
  const { openImport } = useImport()
  const { data: counts } = useScores(countScores)
  const { data: collectionCount } = useCollections((collections) => collections.length)
  // Labels are visible on wide screens: tooltips are only useful on the rail.
  const wide = useMediaQuery('(min-width: 1024px)')

  const badges: Record<string, number | undefined> = {
    '/bibliotheque': counts?.total,
    '/favoris': counts?.favorites,
    '/collections': collectionCount,
  }

  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[72px] flex-col border-r border-line bg-surface md:flex lg:w-[248px]">
      <div className="flex h-16 shrink-0 items-center justify-center px-5 lg:justify-start">
        <NavLink to="/" aria-label={`${APP_NAME} — accueil`} className="rounded-lg">
          <Logo className="hidden lg:inline-flex" />
          <LogoMark className="lg:hidden" />
        </NavLink>
      </div>

      <div className="px-3 pt-2 pb-5 lg:px-4">
        <Tooltip label="Ajouter une partition" side="right" disabled={wide}>
          <Button
            onClick={() => openImport()}
            aria-label="Ajouter une partition"
            className="w-full max-lg:size-12 max-lg:rounded-xl max-lg:px-0 lg:h-10"
          >
            <Plus size={18} strokeWidth={1.75} />
            <span className="hidden lg:inline">Ajouter une partition</span>
          </Button>
        </Tooltip>
      </div>

      <nav aria-label="Navigation principale" className="flex min-h-0 flex-1 flex-col px-3 pb-4 lg:px-4">
        <ul className="space-y-0.5">
          {MAIN_NAV.map((item) => (
            <li key={item.to}>
              <SidebarLink item={item} badge={badges[item.to]} tooltip={!wide} />
            </li>
          ))}
        </ul>
        <div className="mt-auto">
          <SidebarLink item={SETTINGS_NAV} tooltip={!wide} />
        </div>
      </nav>
    </aside>
  )
}

function SidebarLink({ item, badge, tooltip }: { item: NavItem; badge?: number; tooltip: boolean }) {
  const Icon = item.icon
  // The active state is computed here rather than with NavLink's function props:
  // the tooltip trigger (Radix Slot) only merges plain string class names.
  const { pathname } = useResolvedPath(item.to)
  const isActive = useMatch({ path: pathname, end: item.end ?? false }) !== null

  return (
    <Tooltip label={item.label} side="right" disabled={!tooltip}>
      <Link
        to={item.to}
        aria-label={item.label}
        aria-current={isActive ? 'page' : undefined}
        className={cn(
          'relative flex h-12 items-center justify-center gap-3 rounded-[10px] text-[14px] transition-colors duration-150 lg:h-9 lg:justify-start lg:px-2.5',
          isActive ? 'font-medium text-fg' : 'text-fg-2 hover:bg-subtle hover:text-fg',
        )}
      >
        {isActive && (
          <m.span
            layoutId="sidebar-active"
            className="absolute inset-0 rounded-[10px] bg-muted/70 dark:bg-muted"
            transition={{ type: 'spring', bounce: 0.1, duration: 0.4 }}
          />
        )}
        <Icon size={18} strokeWidth={isActive ? 1.75 : 1.5} className="relative shrink-0" />
        <span className="relative hidden flex-1 lg:inline">{item.label}</span>
        {badge !== undefined && badge > 0 && (
          <span className="relative hidden text-xs text-fg-3 tabular lg:inline">{badge}</span>
        )}
      </Link>
    </Tooltip>
  )
}
