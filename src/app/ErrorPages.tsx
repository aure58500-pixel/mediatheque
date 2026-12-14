import { Compass, RotateCcw, TriangleAlert } from 'lucide-react'
import { isRouteErrorResponse, Link, useRouteError } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { Button } from '@/components/ui/Button'
import { useDocumentTitle } from '@/lib/hooks'

export function NotFoundPage() {
  useDocumentTitle('Page introuvable')
  return (
    <EmptyState
      size="lg"
      icon={<Compass strokeWidth={1.5} />}
      title="Page introuvable"
      description="Cette adresse ne correspond à aucune page de votre bibliothèque."
      actions={
        <Button asChild>
          <Link to="/">Revenir à l’accueil</Link>
        </Button>
      }
    />
  )
}

export function RouteError() {
  const error = useRouteError()
  const notFound = isRouteErrorResponse(error) && error.status === 404
  useDocumentTitle(notFound ? 'Page introuvable' : 'Erreur')

  return (
    <div className="flex min-h-dvh items-center justify-center px-6">
      <EmptyState
        size="lg"
        icon={notFound ? <Compass strokeWidth={1.5} /> : <TriangleAlert strokeWidth={1.5} />}
        title={notFound ? 'Page introuvable' : 'Une erreur est survenue'}
        description={
          notFound
            ? 'Cette adresse ne correspond à aucune page.'
            : 'L’affichage de cette page a échoué. Vos partitions ne sont pas affectées.'
        }
        actions={
          <>
            <Button variant="secondary" asChild>
              {/* Plain link (full reload) because the router itself may be the failing part. */}
              <a href={import.meta.env.BASE_URL}>Accueil</a>
            </Button>
            {!notFound && (
              <Button onClick={() => window.location.reload()}>
                <RotateCcw size={16} strokeWidth={1.75} />
                Recharger
              </Button>
            )}
          </>
        }
      />
    </div>
  )
}
