import { createContext, use } from 'react'
import type { LibraryStorage } from './types'

export const StorageContext = createContext<LibraryStorage | null>(null)

export function useStorage(): LibraryStorage {
  const storage = use(StorageContext)
  if (!storage) throw new Error('useStorage must be used inside <StorageProvider>.')
  return storage
}
