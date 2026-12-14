import { createBrowserRouter } from 'react-router'
import { CollectionDetailPage } from '@/features/collections/CollectionDetailPage'
import { CollectionsPage } from '@/features/collections/CollectionsPage'
import { AudiobookPage, MovieDetailPage, SeriesDetailPage, SeriesListPage } from '@/features/catalog/details'
import { CloudFavoritesPage, SearchPage, TrashPage } from '@/features/catalog/collections'
import { AudiobooksPage, BooksPage, DocumentsPage, MoviesPage, VideosPage } from '@/features/catalog/pages'
import { CloudHomePage } from '@/features/home/CloudHomePage'
import { LibraryPage } from '@/features/library/LibraryPage'
import { AlbumPage, ArtistPage, MusicPage, PlaylistPage } from '@/features/music/MusicPage'
import { PhotosPage } from '@/features/photos/PhotosPage'
import { NotFoundPage, RouteError } from '../ErrorPages'
import { CloudRootLayout, CloudShell, LibraryHubPage } from './CloudShell'

const basename = import.meta.env.BASE_URL.replace(/\/+$/, '') || '/'

export const cloudRouter = createBrowserRouter(
  [
    {
      element: <CloudRootLayout />,
      errorElement: <RouteError />,
      hydrateFallbackElement: <div className="min-h-dvh bg-canvas" />,
      children: [
        {
          element: <CloudShell />,
          children: [
            { index: true, element: <CloudHomePage /> },
            { path: 'mediatheque', element: <LibraryHubPage /> },
            { path: 'recherche', element: <SearchPage /> },
            { path: 'films', element: <MoviesPage /> },
            { path: 'films/:mediaId', element: <MovieDetailPage /> },
            { path: 'series', element: <SeriesListPage /> },
            { path: 'series/:seriesId', element: <SeriesDetailPage /> },
            { path: 'musique', element: <MusicPage /> },
            { path: 'musique/album/:albumKey', element: <AlbumPage /> },
            { path: 'musique/artiste/:artist', element: <ArtistPage /> },
            { path: 'musique/playlist/:playlistId', element: <PlaylistPage /> },
            { path: 'livres', element: <BooksPage /> },
            { path: 'livres-audio', element: <AudiobooksPage /> },
            { path: 'livres-audio/:mediaId', element: <AudiobookPage /> },
            { path: 'bibliotheque', element: <LibraryPage /> },
            { path: 'collections', element: <CollectionsPage /> },
            { path: 'collections/:collectionId', element: <CollectionDetailPage /> },
            { path: 'photos', element: <PhotosPage /> },
            { path: 'videos', element: <VideosPage /> },
            { path: 'documents', element: <DocumentsPage /> },
            { path: 'favoris', element: <CloudFavoritesPage /> },
            { path: 'corbeille', element: <TrashPage /> },
            {
              path: 'parametres',
              lazy: () => import('@/features/settings/SettingsPage').then((module) => ({ Component: module.SettingsPage })),
            },
            { path: '*', element: <NotFoundPage /> },
          ],
        },
        // Full-screen readers and players, downloaded only when opened.
        { path: 'partition/:scoreId', lazy: () => import('@/features/reader/ReaderPage').then((module) => ({ Component: module.ReaderPage })) },
        { path: 'lire/:mediaId', lazy: () => import('@/features/reading/ReadPage').then((module) => ({ Component: module.ReadPage })) },
        { path: 'lecture/:mediaId', lazy: () => import('@/features/video/VideoPlayerPage').then((module) => ({ Component: module.VideoPlayerPage })) },
      ],
    },
  ],
  { basename },
)
