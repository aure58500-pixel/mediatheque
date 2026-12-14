import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { NavLink } from 'react-router'
import { Logo } from '@/components/Logo'
import { APP_NAME } from '@/lib/config'
import { useImport } from '@/features/import/context'
import { cn } from '@/lib/cn'
import { MAIN_NAV, SETTINGS_NAV } from './navigation'

/** Compact header for phones, with the always-available “add” action. */
export function MobileTopBar() {
  const { openImport } = useImport()
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <header
      className={cn(
        'glass pt-safe sticky top-0 z-30 border-b transition-colors duration-200 md:hidden',
        scrolled ? 'border-line' : 'border-transparent',
      )}
    >
      <div className="flex h-14 items-center justify-between px-5">
        <NavLink to="/" aria-label={`${APP_NAME} — accueil`} className="rounded-lg">
          <Logo />
        </NavLink>
        <button
          type="button"
          onClick={() => openImport()}
          aria-label="Ajouter une partition"
          className="flex size-10 items-center justify-center rounded-full bg-fg text-canvas transition-transform duration-150 active:scale-95"
        >
          <Plus size={20} strokeWidth={1.75} />
        </button>
      </div>
    </header>
  )
}

const TABS = [...MAIN_NAV, SETTINGS_NAV]

export function MobileTabBar() {
  return (
    <nav
      aria-label="Navigation principale"
      className="glass pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line md:hidden"
    >
      <ul className="mx-auto flex h-16 max-w-lg items-stretch justify-around px-1">
        {TABS.map((item) => {
          const Icon = item.icon
          return (
            <li key={item.to} className="flex flex-1">
              <NavLink
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'flex flex-1 flex-col items-center justify-center gap-1 rounded-xl text-[10.5px] font-medium transition-colors duration-150 active:bg-subtle',
                    isActive ? 'text-fg' : 'text-fg-3',
                  )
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
