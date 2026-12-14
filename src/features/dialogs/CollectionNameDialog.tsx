import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { TextField } from '@/components/ui/Field'
import { useRenameCollection, useCreateCollection } from '@/lib/data/collections'
import { describeStorageError } from '@/lib/storage/errors'
import type { Collection } from '@/lib/storage/types'

export type CollectionDialogState =
  | { mode: 'create'; onCreated?: (collection: Collection) => void }
  | { mode: 'rename'; collection: Collection }

interface CollectionNameDialogProps {
  state: CollectionDialogState | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function CollectionNameDialog({ state, open, onOpenChange }: CollectionNameDialogProps) {
  const isRename = state?.mode === 'rename'
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="sm"
      title={isRename ? 'Renommer la collection' : 'Nouvelle collection'}
      description={isRename ? undefined : 'Regroupez vos partitions par répertoire, niveau ou projet.'}
    >
      {state && (
        <CollectionNameForm
          key={state.mode === 'rename' ? state.collection.id : 'create'}
          state={state}
          onDone={() => onOpenChange(false)}
        />
      )}
    </Dialog>
  )
}

function CollectionNameForm({ state, onDone }: { state: CollectionDialogState; onDone: () => void }) {
  const createCollection = useCreateCollection()
  const renameCollection = useRenameCollection()
  const [name, setName] = useState(state.mode === 'rename' ? state.collection.name : '')
  const [error, setError] = useState<string | null>(null)
  const pending = createCollection.isPending || renameCollection.isPending

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    try {
      if (state.mode === 'rename') {
        await renameCollection.mutateAsync({ id: state.collection.id, name })
      } else {
        const created = await createCollection.mutateAsync(name)
        state.onCreated?.(created)
      }
      onDone()
    } catch (submitError) {
      setError(describeStorageError(submitError))
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <TextField
        label="Nom"
        value={name}
        data-autofocus
        maxLength={80}
        placeholder="Ex. Répertoire acoustique"
        error={error}
        onChange={(event) => {
          setName(event.target.value)
          setError(null)
        }}
      />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onDone} className="max-sm:h-11">
          Annuler
        </Button>
        <Button type="submit" disabled={pending || !name.trim()} className="max-sm:h-11">
          {state.mode === 'rename' ? 'Renommer' : 'Créer'}
        </Button>
      </div>
    </form>
  )
}
