import { lazy, Suspense, useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { useMatch } from 'react-router'
import { ImportContext, type ImportContextValue, type OpenImportOptions } from './context'
import { DropOverlay } from './DropOverlay'
import { ACCEPT_ATTRIBUTE } from './fileAnalysis'
import { useImportQueue } from './useImportQueue'
import { useWindowFileDrop } from './useWindowFileDrop'

// The dialog is only downloaded the first time an import starts.
const ImportDialog = lazy(() => import('./ImportDialog').then((module) => ({ default: module.ImportDialog })))

export function ImportProvider({ children }: { children: ReactNode }) {
  const queue = useImportQueue()
  const { addFiles } = queue
  const [open, setOpen] = useState(false)
  const [used, setUsed] = useState(false)
  const openRef = useRef(false)
  const [collectionId, setCollectionId] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const pendingCollection = useRef<string | undefined>(undefined)

  // The reader is a focused space: dropping files there would be disruptive.
  const inReader = useMatch('/partition/:scoreId') !== null

  const setDialogOpen = useCallback((next: boolean) => {
    openRef.current = next
    if (next) setUsed(true)
    setOpen(next)
  }, [])

  const openImport = useCallback(
    (options?: OpenImportOptions) => {
      if (options?.collectionId !== undefined) setCollectionId(options.collectionId)
      else if (!openRef.current) setCollectionId('')
      if (options?.files?.length) addFiles(options.files)
      setDialogOpen(true)
    },
    [addFiles, setDialogOpen],
  )

  const browseFiles = useCallback((options?: Omit<OpenImportOptions, 'files'>) => {
    pendingCollection.current = options?.collectionId
    inputRef.current?.click()
  }, [])

  const dragging = useWindowFileDrop(!inReader, (files) => openImport({ files }))

  const value = useMemo<ImportContextValue>(() => ({ openImport, browseFiles }), [openImport, browseFiles])

  return (
    <ImportContext value={value}>
      {children}
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT_ATTRIBUTE}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (files.length > 0) openImport({ files, collectionId: pendingCollection.current })
          pendingCollection.current = undefined
        }}
      />
      {used && (
        <Suspense fallback={null}>
          <ImportDialog
            open={open}
            onOpenChange={setDialogOpen}
            queue={queue}
            collectionId={collectionId}
            onCollectionChange={setCollectionId}
            dragging={dragging && open}
            onBrowse={() => browseFiles()}
          />
        </Suspense>
      )}
      <DropOverlay visible={dragging} />
    </ImportContext>
  )
}
