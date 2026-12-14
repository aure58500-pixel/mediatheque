import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { toast } from 'sonner'
import { useStorage } from '@/lib/storage/context'
import { describeStorageError } from '@/lib/storage/errors'
import type { ReadingState, Score, ScorePatch } from '@/lib/storage/types'
import { queryKeys } from './queryClient'

export function useScores<T = Score[]>(select?: (scores: Score[]) => T) {
  const storage = useStorage()
  return useQuery({
    queryKey: queryKeys.scores,
    queryFn: () => storage.listScores(),
    select,
  })
}

export function useScore(id: string | undefined) {
  const select = useCallback((scores: Score[]) => scores.find((score) => score.id === id) ?? null, [id])
  return useScores(select)
}

function replaceInCache(queryClient: QueryClient, score: Score) {
  queryClient.setQueryData<Score[]>(queryKeys.scores, (list) =>
    list?.map((item) => (item.id === score.id ? score : item)),
  )
}

function patchInCache(queryClient: QueryClient, id: string, patch: ScorePatch) {
  queryClient.setQueryData<Score[]>(queryKeys.scores, (list) =>
    list?.map((item) => (item.id === id ? { ...item, ...patch } : item)),
  )
}

/** Optimistic update shared by every “edit a score” mutation. */
function useScorePatchMutation(successMessage?: (score: Score) => string) {
  const storage = useStorage()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: ScorePatch }) => storage.updateScore(id, patch),
    onMutate: async ({ id, patch }) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.scores })
      const previous = queryClient.getQueryData<Score[]>(queryKeys.scores)
      patchInCache(queryClient, id, patch)
      return { previous }
    },
    onError: (error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(queryKeys.scores, context.previous)
      toast.error(describeStorageError(error))
    },
    onSuccess: (score) => {
      replaceInCache(queryClient, score)
      if (successMessage) toast.success(successMessage(score))
    },
  })
}

export function useUpdateScore() {
  return useScorePatchMutation(() => 'Modifications enregistrées')
}

export function useToggleFavorite() {
  const { mutate } = useScorePatchMutation()
  return useCallback(
    (score: Score) => mutate({ id: score.id, patch: { favoritedAt: score.favoritedAt ? null : Date.now() } }),
    [mutate],
  )
}

export function useSetScoreCollections() {
  const { mutate } = useScorePatchMutation()
  return useCallback(
    (score: Score, collectionIds: string[]) => mutate({ id: score.id, patch: { collectionIds } }),
    [mutate],
  )
}

export function useDeleteScore() {
  const storage = useStorage()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (score: Score) => storage.deleteScore(score.id),
    onSuccess: (_result, score) => {
      queryClient.setQueryData<Score[]>(queryKeys.scores, (list) => list?.filter((item) => item.id !== score.id))
      queryClient.removeQueries({ queryKey: queryKeys.thumbnail(score.id) })
      toast.success(`« ${score.title} » a été supprimée`)
    },
    onError: (error) => {
      toast.error(describeStorageError(error))
    },
  })
}

/**
 * Silent updates used by the reader (last opened date, position, speed).
 * They never show a toast and only touch the cache once the write succeeded.
 */
export function useReaderPersistence() {
  const storage = useStorage()
  const queryClient = useQueryClient()

  const save = useCallback(
    async (id: string, patch: ScorePatch) => {
      try {
        const score = await storage.updateScore(id, patch)
        replaceInCache(queryClient, score)
      } catch {
        // Losing a reading position is not worth interrupting the musician.
      }
    },
    [storage, queryClient],
  )

  return {
    markOpened: useCallback((id: string) => save(id, { lastOpenedAt: Date.now() }), [save]),
    saveReading: useCallback((id: string, reading: ReadingState) => save(id, { reading }), [save]),
    saveSpeed: useCallback((id: string, autoScrollSpeed: number) => save(id, { autoScrollSpeed }), [save]),
  }
}
