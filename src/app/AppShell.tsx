import { m } from 'motion/react'
import { Outlet, useLocation } from 'react-router'
import { MobileTabBar, MobileTopBar } from './MobileNav'
import { Sidebar } from './Sidebar'

export function AppShell() {
  const { pathname } = useLocation()
  return (
    <div className="min-h-dvh">
      <a
        href="#contenu"
        className="sr-only z-50 rounded-lg bg-fg px-4 py-2 text-sm text-canvas focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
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
          className="mx-auto w-full max-w-[1400px] px-5 pt-4 pb-32 sm:px-8 sm:pt-8 md:pt-12 md:pb-20 lg:px-12"
        >
          <Outlet />
        </m.main>
      </div>
      <MobileTabBar />
    </div>
  )
}
