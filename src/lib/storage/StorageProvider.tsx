import type { ReactNode } from 'react'
import { StorageContext } from './context'
import type { LibraryStorage } from './types'

export function StorageProvider({ storage, children }: { storage: LibraryStorage; children: ReactNode }) {
  return <StorageContext value={storage}>{children}</StorageContext>
}
