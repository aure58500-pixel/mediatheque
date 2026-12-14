import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/ui/Dialog'
import { useCollectionMembership, useDeleteCollection } from '@/lib/data/collections'
import { useDeleteScore, useScores } from '@/lib/data/scores'
import type { Collection, Score } from '@/lib/storage/types'
import { CollectionNameDialog, type CollectionDialogState } from './CollectionNameDialog'
import { DialogsContext, type CreateCollectionOptions, type LibraryDialogs } from './context'
import { EditScoreDialog } from './EditScoreDialog'

/** Keeps the last target while the closing animation runs. */
function useDialogTarget<T>() {
  const [target, setTarget] = useState<T | null>(null)
  const [open, setOpen] = useState(false)
  const show = useCallback((next: T) => {
    setTarget(next)
    setOpen(true)
  }, [])
  return { target, open, setOpen, show }
}

export function DialogsProvider({ children }: { children: ReactNode }) {
  const edit = useDialogTarget<Score>()
  const removeScore = useDialogTarget<{ score: Score; onDeleted?: () => void }>()
  const collectionName = useDialogTarget<CollectionDialogState>()
  const removeCollection = useDialogTarget<{ collection: Collection; onDeleted?: () => void }>()

  const deleteScore = useDeleteScore()
  const deleteCollection = useDeleteCollection()
  const membership = useCollectionMembership()
  const { data: scores = [] } = useScores()

  const { mutate: addMembers } = membership
  const showCollectionName = collectionName.show

  const createCollection = useCallback(
    (options?: CreateCollectionOptions) => {
      showCollectionName({
        mode: 'create',
        onCreated: (collection) => {
          if (options?.addScoreIds?.length) {
            addMembers({ collectionId: collection.id, add: options.addScoreIds, remove: [] })
          }
          options?.onCreated?.(collection)
          toast.success(`Collection « ${collection.name} » créée`)
        },
      })
    },
    [showCollectionName, addMembers],
  )

  const { show: showEdit } = edit
  const { show: showRemoveScore } = removeScore
  const { show: showRemoveCollection } = removeCollection

  const value = useMemo<LibraryDialogs>(
    () => ({
      editScore: showEdit,
      deleteScore: (score, options) => showRemoveScore({ score, onDeleted: options?.onDeleted }),
      createCollection,
      renameCollection: (collection) => showCollectionName({ mode: 'rename', collection }),
      deleteCollection: (collection, options) => showRemoveCollection({ collection, onDeleted: options?.onDeleted }),
    }),
    [showEdit, showRemoveScore, createCollection, showCollectionName, showRemoveCollection],
  )

  const collectionToDelete = removeCollection.target?.collection
  const memberCount = collectionToDelete
    ? scores.filter((score) => score.collectionIds.includes(collectionToDelete.id)).length
    : 0

  return (
    <DialogsContext value={value}>
      {children}

      <EditScoreDialog
        score={edit.target}
        open={edit.open}
        onOpenChange={edit.setOpen}
        onCreateCollection={(onCreated) => createCollection({ onCreated })}
      />

      <ConfirmDialog
        open={removeScore.open}
        onOpenChange={removeScore.setOpen}
        title="Supprimer cette partition ?"
        description={
          removeScore.target
            ? `« ${removeScore.target.score.title} » et son fichier seront définitivement supprimés de cet appareil.`
            : ''
        }
        confirmLabel="Supprimer"
        pending={deleteScore.isPending}
        onConfirm={() => {
          const target = removeScore.target
          if (!target) return
          deleteScore.mutate(target.score, {
            onSuccess: () => {
              removeScore.setOpen(false)
              target.onDeleted?.()
            },
          })
        }}
      />

      <CollectionNameDialog
        state={collectionName.target}
        open={collectionName.open}
        onOpenChange={collectionName.setOpen}
      />

      <ConfirmDialog
        open={removeCollection.open}
        onOpenChange={removeCollection.setOpen}
        title="Supprimer cette collection ?"
        description={
          collectionToDelete
            ? `La collection « ${collectionToDelete.name} » sera supprimée. ${
                memberCount > 1
                  ? `Ses ${memberCount} partitions restent dans votre bibliothèque.`
                  : memberCount === 1
                    ? 'Sa partition reste dans votre bibliothèque.'
                    : 'Elle ne contient aucune partition.'
              }`
            : ''
        }
        confirmLabel="Supprimer la collection"
        pending={deleteCollection.isPending}
        onConfirm={() => {
          const target = removeCollection.target
          if (!target) return
          deleteCollection.mutate(target.collection, {
            onSuccess: () => {
              removeCollection.setOpen(false)
              target.onDeleted?.()
            },
          })
        }}
      />
    </DialogsContext>
  )
}
