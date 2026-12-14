import { createBrowserRouter } from 'react-router'
import { CollectionDetailPage } from '@/features/collections/CollectionDetailPage'
import { CollectionsPage } from '@/features/collections/CollectionsPage'
import { FavoritesPage } from '@/features/favorites/FavoritesPage'
import { HomePage } from '@/features/home/HomePage'
import { LibraryPage } from '@/features/library/LibraryPage'
import { AppShell } from './AppShell'
import { NotFoundPage, RouteError } from './ErrorPages'
import { RootLayout } from './RootLayout'

/** “/” locally, “/mediatheque” on GitHub Pages: every route is relative to the deployment path. */
const basename = import.meta.env.BASE_URL.replace(/\/+$/, '') || '/'

export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    errorElement: <RouteError />,
    // Shown for the instant it takes to load a lazy route opened directly by URL.
    hydrateFallbackElement: <div className="min-h-dvh bg-canvas" />,
    children: [
      {
        element: <AppShell />,
        children: [
          { index: true, element: <HomePage /> },
          { path: 'bibliotheque', element: <LibraryPage /> },
          { path: 'favoris', element: <FavoritesPage /> },
          { path: 'collections', element: <CollectionsPage /> },
          { path: 'collections/:collectionId', element: <CollectionDetailPage /> },
          {
            path: 'parametres',
            lazy: () => import('@/features/settings/SettingsPage').then((module) => ({ Component: module.SettingsPage })),
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
      {
        // The reader (and PDF.js) is only downloaded when a score is opened.
        path: 'partition/:scoreId',
        lazy: () => import('@/features/reader/ReaderPage').then((module) => ({ Component: module.ReaderPage })),
      },
    ],
  },
], { basename })
