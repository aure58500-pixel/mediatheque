import { createContext, use } from 'react'
import type { MediaKind } from '@/shared/kinds'
import type { MediaAnalysis } from './analyze'

export interface StagedFile {
  id: string
  file: File
  status: 'analyzing' | 'ready' | 'error'
  error?: string
  analysis?: MediaAnalysis
  kind: MediaKind | null
  title: string
  detail: string
  duplicateOf?: { id: string; title: string }
  include: boolean
}

export interface MediaImportContextValue {
  openImport: (kind?: MediaKind | null) => void
  browseFiles: (kind?: MediaKind | null) => void
  addFiles: (files: File[], kind?: MediaKind | null) => void
}

export const MediaImportContext = createContext<MediaImportContextValue | null>(null)

export function useMediaImport(): MediaImportContextValue {
  const value = use(MediaImportContext)
  if (!value) throw new Error('useMediaImport doit être utilisé dans <MediaImportProvider>.')
  return value
}
