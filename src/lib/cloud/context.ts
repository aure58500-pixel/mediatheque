/**
 * Cloud session context and hooks. Type-only imports: this module can be
 * imported by code shared with the local mode without pulling the Firebase SDK.
 */
import type { User } from 'firebase/auth'
import { createContext, use, useSyncExternalStore } from 'react'
import type { MediaRepository, RepositorySnapshot } from './repository'
import type { UploadJob, UploadService } from './uploads'

export interface CloudSession {
  user: User
  repo: MediaRepository
  uploads: UploadService
}

export const CloudSessionContext = createContext<CloudSession | null>(null)

export function useCloud(): CloudSession {
  const session = use(CloudSessionContext)
  if (!session) throw new Error('useCloud doit être utilisé dans <CloudSessionProvider>.')
  return session
}

/** Cloud session when the app runs in cloud mode, `null` in local mode. */
export function useOptionalCloud(): CloudSession | null {
  return use(CloudSessionContext)
}

export function useLibrary(): RepositorySnapshot {
  const { repo } = useCloud()
  return useSyncExternalStore(repo.subscribe, repo.getSnapshot)
}

export function useUploads(): readonly UploadJob[] {
  const { uploads } = useCloud()
  return useSyncExternalStore(uploads.subscribe, uploads.getSnapshot)
}
