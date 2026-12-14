/** Category pages built on the generic CategoryPage. */
import { CategoryPage } from './common'

export function MoviesPage() {
  return (
    <CategoryPage
      kind="movie"
      intro="Vos films personnels, avec affiches, résumés, reprise de lecture et sous-titres."
      tabs={[
        { value: 'tous', label: 'Tous', filter: () => true },
        { value: 'a-regarder', label: 'À regarder', filter: (item) => item.watchlistAt != null },
        { value: 'en-cours', label: 'En cours', filter: (item) => Boolean(item.progress && !item.progress.completed && item.progress.position > 0) },
        { value: 'vus', label: 'Vus', filter: (item) => Boolean(item.progress?.completed) },
      ]}
    />
  )
}

export function VideosPage() {
  return <CategoryPage kind="video" intro="Vos vidéos personnelles : souvenirs, concerts, tutoriels…" />
}

export function BooksPage() {
  return (
    <CategoryPage
      kind="ebook"
      intro="Livres PDF et EPUB, avec marque-pages, taille du texte et reprise de lecture."
      tabs={[
        { value: 'tous', label: 'Tous', filter: () => true },
        { value: 'en-cours', label: 'En cours', filter: (item) => Boolean((item.progress && !item.progress.completed) || item.reading) },
        { value: 'epub', label: 'EPUB', filter: (item) => item.file.format === 'epub' },
        { value: 'pdf', label: 'PDF', filter: (item) => item.file.format === 'pdf' },
      ]}
    />
  )
}

export function AudiobooksPage() {
  return <CategoryPage kind="audiobook" intro="Livres audio avec chapitres, vitesse de lecture, minuteur de sommeil et reprise automatique." />
}

export function DocumentsPage() {
  return <CategoryPage kind="document" intro="Documents PDF, texte, Office et archives, consultables ou téléchargeables." />
}
