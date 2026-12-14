import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useReducer, useRef } from 'react'
import { queryKeys } from '@/lib/data/queryClient'
import { createId } from '@/lib/id'
import { useStorage } from '@/lib/storage/context'
import { describeStorageError, isQuotaError } from '@/lib/storage/errors'
import type { Score } from '@/lib/storage/types'
import { analyzeFile, describeImportError, isAbortError, type FileAnalysis } from './fileAnalysis'
import { suggestFromFileName } from './metadata'

export type StagedStatus = 'analyzing' | 'ready' | 'error' | 'saving' | 'saved'

export interface StagedItem {
  id: string
  file: File
  status: StagedStatus
  /** Analysis progress, 0 → 1. */
  progress: number
  error: string | null
  analysis: FileAnalysis | null
  thumbnailUrl: string | null
  title: string
  artist: string
  titleEdited: boolean
  artistEdited: boolean
  /** Title of an existing score with the same content. */
  duplicateOf: string | null
  /** Another file of the current selection has the same content. */
  duplicateInBatch: boolean
  scoreId: string | null
}

type Action =
  | { type: 'add'; items: StagedItem[] }
  | { type: 'progress'; id: string; progress: number }
  | { type: 'analyzed'; id: string; analysis: FileAnalysis; thumbnailUrl: string; duplicateOf: string | null }
  | { type: 'failed'; id: string; error: string }
  | { type: 'edit'; id: string; title?: string; artist?: string }
  | { type: 'applyArtist'; artist: string }
  | { type: 'remove'; id: string }
  | { type: 'saving'; id: string }
  | { type: 'saved'; id: string; scoreId: string }
  | { type: 'clear' }

function markBatchDuplicates(items: StagedItem[]): StagedItem[] {
  const seen = new Set<string>()
  return items.map((item) => {
    const hash = item.analysis?.hash
    if (!hash) return item.duplicateInBatch ? { ...item, duplicateInBatch: false } : item
    const duplicate = seen.has(hash)
    seen.add(hash)
    return item.duplicateInBatch === duplicate ? item : { ...item, duplicateInBatch: duplicate }
  })
}

function update(items: StagedItem[], id: string, patch: Partial<StagedItem>): StagedItem[] {
  return items.map((item) => (item.id === id ? { ...item, ...patch } : item))
}

function reducer(items: StagedItem[], action: Action): StagedItem[] {
  switch (action.type) {
    case 'add':
      return [...items, ...action.items]
    case 'progress':
      return update(items, action.id, { progress: action.progress })
    case 'analyzed': {
      const item = items.find((candidate) => candidate.id === action.id)
      if (!item) return items
      // The same file dropped twice: keep the first copy only.
      const hash = action.analysis.hash
      if (hash && items.some((other) => other.id !== item.id && other.analysis?.hash === hash && other.status !== 'error')) {
        return update(items, action.id, {
          status: 'error',
          progress: 1,
          error: 'Ce fichier figure déjà dans la sélection.',
        })
      }
      const next = update(items, action.id, {
        status: 'ready',
        progress: 1,
        analysis: action.analysis,
        thumbnailUrl: action.thumbnailUrl,
        duplicateOf: action.duplicateOf,
        title: item.titleEdited ? item.title : action.analysis.suggestion.title,
        artist: item.artistEdited ? item.artist : action.analysis.suggestion.artist,
      })
      return markBatchDuplicates(next)
    }
    case 'failed':
      return update(items, action.id, { status: 'error', error: action.error })
    case 'edit':
      return items.map((item) => {
        if (item.id !== action.id) return item
        return {
          ...item,
          ...(action.title !== undefined && { title: action.title, titleEdited: true }),
          ...(action.artist !== undefined && { artist: action.artist, artistEdited: true }),
        }
      })
    case 'applyArtist':
      return items.map((item) =>
        item.status === 'ready' || item.status === 'analyzing'
          ? { ...item, artist: action.artist, artistEdited: true }
          : item,
      )
    case 'remove':
      return markBatchDuplicates(items.filter((item) => item.id !== action.id))
    case 'saving':
      return update(items, action.id, { status: 'saving' })
    case 'saved':
      return update(items, action.id, { status: 'saved', scoreId: action.scoreId })
    case 'clear':
      return []
  }
}

const ANALYSIS_CONCURRENCY = 2

export interface ImportOutcome {
  saved: Score[]
  /** Staged item ids that were stored successfully. */
  savedItemIds: string[]
  failed: number
}

export function useImportQueue() {
  const storage = useStorage()
  const queryClient = useQueryClient()
  const [items, dispatch] = useReducer(reducer, [])

  const itemsRef = useRef(items)
  useEffect(() => {
    itemsRef.current = items
  }, [items])

  const pending = useRef<StagedItem[]>([])
  const running = useRef(0)
  const controllers = useRef(new Map<string, AbortController>())
  const urls = useRef(new Map<string, string>())
  const pumpRef = useRef<() => void>(() => undefined)

  const pump = useCallback(() => {
    while (running.current < ANALYSIS_CONCURRENCY && pending.current.length > 0) {
      const item = pending.current.shift()!
      const controller = new AbortController()
      controllers.current.set(item.id, controller)
      running.current += 1

      let lastReported = 0
      analyzeFile(
        item.file,
        (progress) => {
          // Avoid flooding React with updates while reading large files.
          if (progress - lastReported >= 0.05 || progress === 1) {
            lastReported = progress
            dispatch({ type: 'progress', id: item.id, progress })
          }
        },
        controller.signal,
      )
        .then(async (analysis) => {
          if (controller.signal.aborted) return
          const duplicates = analysis.hash ? await storage.findScoresByHash(analysis.hash).catch(() => []) : []
          if (controller.signal.aborted) return
          const thumbnailUrl = URL.createObjectURL(analysis.thumbnail)
          urls.current.set(item.id, thumbnailUrl)
          dispatch({
            type: 'analyzed',
            id: item.id,
            analysis,
            thumbnailUrl,
            duplicateOf: duplicates[0]?.title ?? null,
          })
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted || isAbortError(error)) return
          dispatch({ type: 'failed', id: item.id, error: describeImportError(error) })
        })
        .finally(() => {
          controllers.current.delete(item.id)
          running.current -= 1
          pumpRef.current()
        })
    }
  }, [storage])

  useEffect(() => {
    pumpRef.current = pump
  }, [pump])

  const addFiles = useCallback(
    (files: File[]) => {
      if (files.length === 0) return
      const staged = files.map<StagedItem>((file) => {
        const suggestion = suggestFromFileName(file.name)
        return {
          id: createId(),
          file,
          status: 'analyzing',
          progress: 0,
          error: null,
          analysis: null,
          thumbnailUrl: null,
          title: suggestion.title,
          artist: suggestion.artist,
          titleEdited: false,
          artistEdited: false,
          duplicateOf: null,
          duplicateInBatch: false,
          scoreId: null,
        }
      })
      dispatch({ type: 'add', items: staged })
      pending.current.push(...staged)
      pump()
    },
    [pump],
  )

  const releaseItem = useCallback((id: string) => {
    controllers.current.get(id)?.abort()
    controllers.current.delete(id)
    pending.current = pending.current.filter((item) => item.id !== id)
    const url = urls.current.get(id)
    if (url) URL.revokeObjectURL(url)
    urls.current.delete(id)
  }, [])

  const remove = useCallback(
    (id: string) => {
      releaseItem(id)
      dispatch({ type: 'remove', id })
    },
    [releaseItem],
  )

  const clear = useCallback(() => {
    for (const id of [...controllers.current.keys(), ...urls.current.keys()]) releaseItem(id)
    pending.current = []
    dispatch({ type: 'clear' })
  }, [releaseItem])

  // Release everything when the provider unmounts.
  useEffect(() => clear, [clear])

  const edit = useCallback((id: string, patch: { title?: string; artist?: string }) => {
    dispatch({ type: 'edit', id, ...patch })
  }, [])

  const applyArtistToAll = useCallback((artist: string) => dispatch({ type: 'applyArtist', artist }), [])

  /** Saves every analysed file. Progress is reported in stored bytes. */
  const save = useCallback(
    async (collectionIds: string[], onProgress: (fraction: number) => void): Promise<ImportOutcome> => {
      const ready = itemsRef.current.filter((item) => item.status === 'ready' && item.analysis)
      const totalBytes = ready.reduce((sum, item) => sum + item.analysis!.original.size, 0) || 1
      let storedBytes = 0
      let failed = 0
      const saved: Score[] = []
      const savedItemIds: string[] = []
      onProgress(0)

      for (let index = 0; index < ready.length; index++) {
        const item = ready[index]
        const analysis = item.analysis!
        dispatch({ type: 'saving', id: item.id })
        try {
          const score = await storage.createScore({
            title: item.title.trim() || analysis.suggestion.title,
            artist: item.artist.trim(),
            kind: analysis.kind,
            pageCount: analysis.pageCount,
            aspectRatio: analysis.aspectRatio,
            file: { name: item.file.name, type: analysis.mime, size: analysis.original.size, hash: analysis.hash },
            collectionIds,
            original: analysis.original,
            thumbnail: analysis.thumbnail,
          })
          saved.push(score)
          savedItemIds.push(item.id)
          dispatch({ type: 'saved', id: item.id, scoreId: score.id })
        } catch (error) {
          failed += 1
          dispatch({ type: 'failed', id: item.id, error: describeStorageError(error) })
          if (isQuotaError(error)) {
            // The remaining files would fail the same way.
            for (const rest of ready.slice(index + 1)) {
              failed += 1
              dispatch({ type: 'failed', id: rest.id, error: describeStorageError(error) })
            }
            break
          }
        }
        storedBytes += analysis.original.size
        onProgress(storedBytes / totalBytes)
      }

      if (saved.length > 0) await queryClient.invalidateQueries({ queryKey: queryKeys.scores })
      return { saved, savedItemIds, failed }
    },
    [storage, queryClient],
  )

  return { items, addFiles, remove, clear, edit, applyArtistToAll, save }
}
