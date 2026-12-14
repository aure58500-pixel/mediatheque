import { FolderClosed, Plus } from 'lucide-react'
import { AnimatePresence, m } from 'motion/react'
import { useMemo } from 'react'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Feedback'
import { useLibraryDialogs } from '@/features/dialogs/context'
import { sortScores } from '@/features/scores/filters'
import { useCollections } from '@/lib/data/collections'
import { useScores } from '@/lib/data/scores'
import { useDocumentTitle } from '@/lib/hooks'
import type { Score } from '@/lib/storage/types'
import { CollectionCard } from './CollectionCard'

export function CollectionsPage() {
  useDocumentTitle('Collections')
  const dialogs = useLibraryDialogs()
  const { data: collections = [], isPending } = useCollections()
  const { data: scores = [] } = useScores()

  const members = useMemo(() => {
    const map = new Map<string, Score[]>()
    for (const score of sortScores(scores, 'added')) {
      for (const id of score.collectionIds) {
        const list = map.get(id)
        if (list) list.push(score)
        else map.set(id, [score])
      }
    }
    return map
  }, [scores])

  return (
    <div className="space-y-8">
      <PageHeader
        title="Collections"
        subtitle={
          isPending
            ? '\u00a0'
            : collections.length > 0
              ? `${collections.length} collection${collections.length > 1 ? 's' : ''}`
              : 'Organisez vos partitions comme vous le souhaitez'
        }
        actions={
          collections.length > 0 ? (
            <Button onClick={() => dialogs.createCollection()}>
              <Plus size={17} strokeWidth={1.75} />
              <span className="max-sm:hidden">Nouvelle collection</span>
              <span className="sm:hidden">Nouvelle</span>
            </Button>
          ) : undefined
        }
      />

      {isPending ? (
        <div className="flex justify-center py-20 text-fg-3">
          <Spinner label="Chargement des collections" />
        </div>
      ) : collections.length === 0 ? (
        <EmptyState
          size="lg"
          icon={<FolderClosed strokeWidth={1.5} />}
          title="Aucune collection"
          description="Regroupez vos partitions par répertoire, par niveau ou par projet : « Concert de juin », « Fingerstyle », « À travailler »…"
          actions={
            <Button size="lg" onClick={() => dialogs.createCollection()}>
              <Plus size={18} strokeWidth={1.75} />
              Créer une collection
            </Button>
          }
        />
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-x-5 gap-y-8 sm:grid-cols-[repeat(auto-fill,minmax(220px,1fr))] sm:gap-x-6 sm:gap-y-10">
          <AnimatePresence initial={false} mode="popLayout">
            {collections.map((collection) => (
              <m.li
                key={collection.id}
                layout
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="min-w-0"
              >
                <CollectionCard collection={collection} scores={members.get(collection.id) ?? []} />
              </m.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </div>
  )
}
