import { Library, Plus, SearchX } from 'lucide-react'
import { useMemo, useRef } from 'react'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Feedback'
import { useImport } from '@/features/import/context'
import { filterScores, sortScores } from '@/features/scores/filters'
import { ScoreCollectionView } from '@/features/scores/ScoreViews'
import { isCloudMode } from '@/lib/cloud/config'
import { useCollections } from '@/lib/data/collections'
import { useScores } from '@/lib/data/scores'
import { formatScoreCount } from '@/lib/format'
import { useDocumentTitle, useSlashToFocus } from '@/lib/hooks'
import { useSettings } from '@/lib/settings/hooks'
import { updateSettings } from '@/lib/settings/store'
import { LibraryToolbar } from './LibraryToolbar'
import { useLibraryParams } from './useLibraryParams'

// In the cloud médiathèque, this page is the “Partitions” category.
const TITLE = isCloudMode ? 'Partitions' : 'Bibliothèque'

export function LibraryPage() {
  useDocumentTitle(TITLE)
  const { openImport } = useImport()
  const { data: scores = [], isPending } = useScores()
  const { data: collections = [] } = useCollections()
  const view = useSettings((settings) => settings.libraryView)
  const library = useLibraryParams()
  const searchRef = useRef<HTMLInputElement>(null)
  useSlashToFocus(searchRef)

  const { filters, sort } = library
  const visible = useMemo(() => sortScores(filterScores(scores, filters), sort), [scores, filters, sort])
  const filtering = Boolean(filters.query.trim() || filters.collectionId || filters.favoritesOnly || filters.kind)

  return (
    <div className="space-y-8">
      <PageHeader
        title={TITLE}
        subtitle={
          isPending
            ? '\u00a0'
            : filtering
              ? `${visible.length} sur ${formatScoreCount(scores.length)}`
              : scores.length > 0
                ? formatScoreCount(scores.length)
                : 'Aucune partition pour l’instant'
        }
        actions={
          <Button onClick={() => openImport()} className="max-md:hidden">
            <Plus size={17} strokeWidth={1.75} />
            Importer
          </Button>
        }
      />

      {isPending ? (
        <div className="flex justify-center py-20 text-fg-3">
          <Spinner label="Chargement de la bibliothèque" />
        </div>
      ) : scores.length === 0 ? (
        <EmptyState
          size="lg"
          icon={<Library strokeWidth={1.5} />}
          title={isCloudMode ? 'Aucune partition' : 'Votre bibliothèque est vide'}
          description="Importez des partitions au format PDF, PNG ou JPG. Elles s’afficheront ici avec un aperçu de leur première page."
          actions={
            <Button size="lg" onClick={() => openImport()}>
              <Plus size={18} strokeWidth={1.75} />
              Importer des partitions
            </Button>
          }
        />
      ) : (
        <>
          <LibraryToolbar
            filters={filters}
            sort={sort}
            collections={collections}
            searchRef={searchRef}
            onQueryChange={library.setQuery}
            onSortChange={(librarySort) => {
              updateSettings({ librarySort })
              library.clearSortParam()
            }}
            onCollectionChange={library.setCollection}
            onFavoritesOnlyChange={library.setFavoritesOnly}
            onKindChange={library.setKind}
            onReset={library.resetFilters}
          />
          {visible.length > 0 ? (
            <ScoreCollectionView view={view} scores={visible} />
          ) : (
            <EmptyState
              icon={<SearchX strokeWidth={1.5} />}
              title="Aucune partition ne correspond"
              description={
                filters.query.trim()
                  ? `Aucun résultat pour « ${filters.query.trim()} » avec les filtres actuels.`
                  : 'Aucune partition ne correspond aux filtres sélectionnés.'
              }
              actions={
                <Button variant="secondary" onClick={library.resetFilters}>
                  Réinitialiser la recherche
                </Button>
              }
            />
          )}
        </>
      )}
    </div>
  )
}
