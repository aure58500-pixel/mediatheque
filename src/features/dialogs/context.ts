import { createContext, use } from 'react'
import type { Collection, Score } from '@/lib/storage/types'

export interface CreateCollectionOptions {
  /** Scores added to the new collection right after its creation. */
  addScoreIds?: string[]
  onCreated?: (collection: Collection) => void
}

export interface LibraryDialogs {
  editScore: (score: Score) => void
  deleteScore: (score: Score, options?: { onDeleted?: () => void }) => void
  createCollection: (options?: CreateCollectionOptions) => void
  renameCollection: (collection: Collection) => void
  deleteCollection: (collection: Collection, options?: { onDeleted?: () => void }) => void
}

export const DialogsContext = createContext<LibraryDialogs | null>(null)

/** Shared dialogs (one instance for the whole app instead of one per card). */
export function useLibraryDialogs(): LibraryDialogs {
  const context = use(DialogsContext)
  if (!context) throw new Error('useLibraryDialogs must be used inside <DialogsProvider>.')
  return context
}
