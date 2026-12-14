import { createContext, use } from 'react'

export interface OpenImportOptions {
  files?: File[]
  /** Collection pre-selected in the dialog. */
  collectionId?: string
}

export interface ImportContextValue {
  /** Opens the import dialog, optionally with files already selected. */
  openImport: (options?: OpenImportOptions) => void
  /** Opens the system file picker directly, then the dialog with the chosen files. */
  browseFiles: (options?: Omit<OpenImportOptions, 'files'>) => void
}

export const ImportContext = createContext<ImportContextValue | null>(null)

export function useImport(): ImportContextValue {
  const context = use(ImportContext)
  if (!context) throw new Error('useImport must be used inside <ImportProvider>.')
  return context
}
