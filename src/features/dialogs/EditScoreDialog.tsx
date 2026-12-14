import { Check, Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { TextField } from '@/components/ui/Field'
import { cn } from '@/lib/cn'
import { useCollections } from '@/lib/data/collections'
import { useUpdateScore } from '@/lib/data/scores'
import type { Collection, Score } from '@/lib/storage/types'

type CreateCollection = (onCreated: (collection: Collection) => void) => void

interface EditScoreDialogProps {
  score: Score | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreateCollection: CreateCollection
}

export function EditScoreDialog({ score, open, onOpenChange, onCreateCollection }: EditScoreDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Modifier la partition"
      description={score ? score.file.name : undefined}
    >
      {score && (
        <EditScoreForm
          key={score.id}
          score={score}
          onDone={() => onOpenChange(false)}
          onCreateCollection={onCreateCollection}
        />
      )}
    </Dialog>
  )
}

function EditScoreForm({
  score,
  onDone,
  onCreateCollection,
}: {
  score: Score
  onDone: () => void
  onCreateCollection: CreateCollection
}) {
  const { data: collections = [] } = useCollections()
  const updateScore = useUpdateScore()
  const [title, setTitle] = useState(score.title)
  const [artist, setArtist] = useState(score.artist)
  const [collectionIds, setCollectionIds] = useState<string[]>(score.collectionIds)
  const [error, setError] = useState<string | null>(null)

  const toggle = (id: string) =>
    setCollectionIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!title.trim()) {
      setError('Le titre est obligatoire.')
      return
    }
    updateScore.mutate(
      { id: score.id, patch: { title, artist, collectionIds } },
      { onSuccess: onDone },
    )
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <TextField
        label="Titre"
        value={title}
        maxLength={160}
        data-autofocus
        error={error}
        onChange={(event) => {
          setTitle(event.target.value)
          setError(null)
        }}
      />
      <TextField
        label="Artiste"
        value={artist}
        maxLength={120}
        placeholder="Facultatif"
        onChange={(event) => setArtist(event.target.value)}
      />

      <fieldset>
        <legend className="mb-2 text-[13px] font-medium text-fg-2">Collections</legend>
        <div className="flex flex-wrap gap-2">
          {collections.map((collection) => {
            const active = collectionIds.includes(collection.id)
            return (
              <button
                key={collection.id}
                type="button"
                role="checkbox"
                aria-checked={active}
                onClick={() => toggle(collection.id)}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium ring-1 ring-inset transition-colors duration-150',
                  active ? 'bg-fg text-canvas ring-fg' : 'text-fg-2 ring-line-strong hover:bg-subtle hover:text-fg',
                )}
              >
                {active && <Check size={14} strokeWidth={2} />}
                {collection.name}
              </button>
            )
          })}
          <button
            type="button"
            onClick={() => onCreateCollection((created) => setCollectionIds((ids) => [...ids, created.id]))}
            className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-fg-2 ring-1 ring-line-strong ring-inset transition-colors hover:bg-subtle hover:text-fg"
          >
            <Plus size={14} strokeWidth={1.75} />
            Nouvelle collection
          </button>
        </div>
      </fieldset>

      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onDone} className="max-sm:h-11">
          Annuler
        </Button>
        <Button type="submit" disabled={updateScore.isPending} className="max-sm:h-11">
          Enregistrer
        </Button>
      </div>
    </form>
  )
}
