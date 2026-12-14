import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { toast } from 'sonner'
import { useStorage } from '@/lib/storage/context'
import { describeStorageError } from '@/lib/storage/errors'
import type { Collection, Score } from '@/lib/storage/types'
import { queryKeys } from './queryClient'

export function useCollections<T = Collection[]>(select?: (collections: Collection[]) => T) {
  const storage = useStorage()
  return useQuery({
    queryKey: queryKeys.collections,
    queryFn: () => storage.listCollections(),
    select,
  })
}

export function useCollection(id: string | undefined) {
  const select = useCallback(
    (collections: Collection[]) => collections.find((collection) => collection.id === id) ?? null,
    [id],
  )
  return useCollections(select)
}

/** Errors are returned to the caller so dialogs can display them inline. */
export function useCreateCollection() {
  const storage = useStorage()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => storage.createCollection(name),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.collections }),
  })
}

export function useRenameCollection() {
  const storage = useStorage()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => storage.renameCollection(id, name),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.collections }),
  })
}

export function useDeleteCollection() {
  const storage = useStorage()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (collection: Collection) => storage.deleteCollection(collection.id),
    onSuccess: (_result, collection) => {
      queryClient.setQueryData<Collection[]>(queryKeys.collections, (list) =>
        list?.filter((item) => item.id !== collection.id),
      )
      queryClient.setQueryData<Score[]>(queryKeys.scores, (list) =>
        list?.map((score) =>
          score.collectionIds.includes(collection.id)
            ? { ...score, collectionIds: score.collectionIds.filter((id) => id !== collection.id) }
            : score,
        ),
      )
      toast.success(`La collection « ${collection.name} » a été supprimée`)
    },
    onError: (error) => {
      toast.error(describeStorageError(error))
    },
  })
}

export function useCollectionMembership() {
  const storage = useStorage()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ collectionId, add, remove }: { collectionId: string; add: string[]; remove: string[] }) => {
      await storage.setCollectionMembership(collectionId, add, true)
      await storage.setCollectionMembership(collectionId, remove, false)
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.scores }),
    onError: (error) => {
      toast.error(describeStorageError(error))
    },
  })
}
