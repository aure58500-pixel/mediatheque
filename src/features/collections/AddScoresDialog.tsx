import { Check } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { SearchField } from '@/components/ui/Field'
import { EMPTY_FILTERS, filterScores, sortScores } from '@/features/scores/filters'
import { ScoreThumbnail } from '@/features/scores/ScoreThumbnail'
import { cn } from '@/lib/cn'
import { useCollectionMembership } from '@/lib/data/collections'
import { useScores } from '@/lib/data/scores'
import { formatPages } from '@/lib/format'
import type { Collection } from '@/lib/storage/types'

interface AddScoresDialogProps {
  collection: Collection
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function AddScoresDialog({ collection, open, onOpenChange }: AddScoresDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title="Gérer les partitions"
      description={`Choisissez les partitions de « ${collection.name} ».`}
      bodyClassName="flex flex-col overflow-hidden p-0"
    >
      {open && <AddScoresForm collection={collection} onDone={() => onOpenChange(false)} />}
    </Dialog>
  )
}

function AddScoresForm({ collection, onDone }: { collection: Collection; onDone: () => void }) {
  const { data: scores = [] } = useScores()
  const membership = useCollectionMembership()
  const [query, setQuery] = useState('')
  // Membership when the dialog opened: used to compute what changed.
  const [initial] = useState(
    () => new Set(scores.filter((score) => score.collectionIds.includes(collection.id)).map((score) => score.id)),
  )
  const [selected, setSelected] = useState<Set<string>>(() => new Set(initial))

  const visible = useMemo(
    () => sortScores(filterScores(scores, { ...EMPTY_FILTERS, query }), 'title'),
    [scores, query],
  )

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const add = [...selected].filter((id) => !initial.has(id))
  const remove = [...initial].filter((id) => !selected.has(id))
  const changed = add.length + remove.length > 0

  const save = () => {
    membership.mutate(
      { collectionId: collection.id, add, remove },
      {
        onSuccess: () => {
          toast.success('Collection mise à jour')
          onDone()
        },
      },
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-6 pt-2 pb-3">
        <SearchField label="Filtrer les partitions" placeholder="Filtrer" value={query} onValueChange={setQuery} />
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto px-3 pb-2" aria-label="Partitions">
        {visible.map((score) => {
          const checked = selected.has(score.id)
          return (
            <li key={score.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={checked}
                onClick={() => toggle(score.id)}
                className="flex w-full items-center gap-4 rounded-xl px-3 py-2 text-left transition-colors hover:bg-subtle"
              >
                <ScoreThumbnail
                  score={score}
                  className="aspect-[3/4] w-9 shrink-0 rounded-[4px] ring-1 ring-black/[0.08]"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{score.title}</span>
                  <span className="block truncate text-[13px] text-fg-2">
                    {[score.artist, formatPages(score.pageCount)].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span
                  className={cn(
                    'flex size-5 shrink-0 items-center justify-center rounded-md ring-1 ring-inset transition-colors duration-150',
                    checked ? 'bg-fg text-canvas ring-fg' : 'ring-line-strong',
                  )}
                >
                  {checked && <Check size={13} strokeWidth={2.25} />}
                </span>
              </button>
            </li>
          )
        })}
        {visible.length === 0 && (
          <li className="px-3 py-10 text-center text-sm text-fg-2">Aucune partition ne correspond.</li>
        )}
      </ul>
      <div className="flex flex-col-reverse gap-2 border-t border-line px-6 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-end sm:pb-4">
        <p className="mr-auto text-[13px] text-fg-3 max-sm:hidden">
          {selected.size} sélectionnée{selected.size > 1 ? 's' : ''}
        </p>
        <Button variant="secondary" onClick={onDone} className="max-sm:h-11">
          Annuler
        </Button>
        <Button onClick={save} disabled={!changed || membership.isPending} className="max-sm:h-11">
          Enregistrer
        </Button>
      </div>
    </div>
  )
}
