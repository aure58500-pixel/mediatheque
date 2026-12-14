import { Star } from 'lucide-react'
import { Link } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Feedback'
import { ScoreCollectionView } from '@/features/scores/ScoreViews'
import { ViewToggle } from '@/features/scores/ViewToggle'
import { useScores } from '@/lib/data/scores'
import { formatScoreCount } from '@/lib/format'
import { useDocumentTitle } from '@/lib/hooks'
import { useSettings } from '@/lib/settings/hooks'
import type { Score } from '@/lib/storage/types'

const selectFavorites = (scores: Score[]) =>
  scores
    .filter((score) => score.favoritedAt !== null)
    .sort((a, b) => (b.favoritedAt ?? 0) - (a.favoritedAt ?? 0))

export function FavoritesPage() {
  useDocumentTitle('Favoris')
  const { data: favorites = [], isPending } = useScores(selectFavorites)
  const { data: total = 0 } = useScores((scores) => scores.length)
  const view = useSettings((settings) => settings.libraryView)

  return (
    <div className="space-y-8">
      <PageHeader
        title="Favoris"
        subtitle={isPending ? '\u00a0' : favorites.length > 0 ? formatScoreCount(favorites.length) : 'Vos morceaux préférés, à portée de main'}
        actions={favorites.length > 0 ? <ViewToggle /> : undefined}
      />
      {isPending ? (
        <div className="flex justify-center py-20 text-fg-3">
          <Spinner label="Chargement des favoris" />
        </div>
      ) : favorites.length === 0 ? (
        <EmptyState
          size="lg"
          icon={<Star strokeWidth={1.5} />}
          title="Aucun favori pour l’instant"
          description="Ajoutez une partition à vos favoris avec l’étoile affichée sur sa vignette ou dans son menu d’actions."
          actions={
            total > 0 ? (
              <Button variant="secondary" asChild>
                <Link to="/bibliotheque">Parcourir la bibliothèque</Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ScoreCollectionView view={view} scores={favorites} />
      )}
    </div>
  )
}
