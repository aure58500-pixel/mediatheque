import { Outlet, ScrollRestoration } from 'react-router'
import { DialogsProvider } from '@/features/dialogs/DialogsProvider'
import { ImportProvider } from '@/features/import/ImportProvider'

/** Providers that need the router (navigation from dialogs, current route…). */
export function RootLayout() {
  return (
    <DialogsProvider>
      <ImportProvider>
        <Outlet />
        <ScrollRestoration />
      </ImportProvider>
    </DialogsProvider>
  )
}
