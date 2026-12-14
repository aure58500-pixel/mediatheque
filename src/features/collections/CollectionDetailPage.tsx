import { ChevronLeft, FolderOpen, ListPlus, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Feedback'
import { NotFoundPage } from '@/app/ErrorPages'
import { useImport } from '@/features/import/context'
import { sortScores } from '@/features/scores/filters'
import { ScoreCollectionView } from '@/features/scores/ScoreViews'
import { ViewToggle } from '@/features/scores/ViewToggle'
import { useCollection } from '@/lib/data/collections'
import { useScores } from '@/lib/data/scores'
import { formatScoreCount } from '@/lib/format'
import { useDocumentTitle } from '@/lib/hooks'
import { useSettings } from '@/lib/settings/hooks'
import { AddScoresDialog } from './AddScoresDialog'
import { CollectionActionsMenu } from './CollectionCard'

export function CollectionDetailPage() {
  const { collectionId } = useParams()
  const navigate = useNavigate()
  const { openImport } = useImport()
  const { data: collection, isPending } = useCollection(collectionId)
  const { data: scores = [] } = useScores()
  const sort = useSettings((settings) => settings.librarySort)
  const view = useSettings((settings) => settings.libraryView)
  const [managing, setManaging] = useState(false)
  useDocumentTitle(collection?.name ?? 'Collection')

  const members = useMemo(
    () => (collectionId ? sortScores(scores.filter((score) => score.collectionIds.includes(collectionId)), sort) : []),
    [scores, collectionId, sort],
  )

  if (isPending) {
    return (
      <div className="flex justify-center py-24 text-fg-3">
        <Spinner label="Chargement de la collection" />
      </div>
    )
  }
  if (!collection) return <NotFoundPage />

  return (
    <div className="space-y-8">
      <div>
        <Link
          to="/collections"
          className="-ml-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[13px] font-medium text-fg-2 transition-colors hover:text-fg"
        >
          <ChevronLeft size={16} strokeWidth={1.5} />
          Collections
        </Link>
        <PageHeader
          className="mt-3"
          title={collection.name}
          subtitle={members.length > 0 ? formatScoreCount(members.length) : 'Collection vide'}
          actions={
            <>
              {members.length > 0 && <ViewToggle />}
              <Button variant="secondary" onClick={() => setManaging(true)} disabled={scores.length === 0}>
                <ListPlus size={17} strokeWidth={1.5} />
                <span className="max-sm:hidden">Gérer les partitions</span>
              </Button>
              <CollectionActionsMenu
                collection={collection}
                showOpen={false}
                onImport={() => openImport({ collectionId: collection.id })}
                onDeleted={() => navigate('/collections', { replace: true })}
              />
            </>
          }
        />
      </div>

      {members.length === 0 ? (
        <EmptyState
          icon={<FolderOpen strokeWidth={1.5} />}
          title="Cette collection est vide"
          description={
            scores.length > 0
              ? 'Ajoutez des partitions de votre bibliothèque ou importez-en de nouvelles directement ici.'
              : 'Importez des partitions directement dans cette collection.'
          }
          actions={
            <>
              {scores.length > 0 && (
                <Button variant="secondary" onClick={() => setManaging(true)}>
                  <ListPlus size={17} strokeWidth={1.5} />
                  Ajouter des partitions
                </Button>
              )}
              <Button onClick={() => openImport({ collectionId: collection.id })}>
                <Plus size={17} strokeWidth={1.75} />
                Importer
              </Button>
            </>
          }
        />
      ) : (
        <ScoreCollectionView view={view} scores={members} collection={collection} />
      )}

      <AddScoresDialog collection={collection} open={managing} onOpenChange={setManaging} />
    </div>
  )
}
