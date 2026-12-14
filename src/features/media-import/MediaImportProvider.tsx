/**
 * Import in cloud mode: file picker, drag and drop anywhere in the window,
 * analysis in the browser, then the upload queue (UploadService).
 *
 * Also provides the historical import context of the score pages, so their
 * “Importer” buttons open this dialog with the Scores category selected.
 */
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { toast } from 'sonner'
import { DropOverlay } from '@/features/import/DropOverlay'
import { ImportContext, type ImportContextValue } from '@/features/import/context'
import { useWindowFileDrop } from '@/features/import/useWindowFileDrop'
import { useCloud } from '@/lib/cloud/context'
import type { MediaKind } from '@/shared/kinds'
import { analyzeMedia, matchSubtitles } from './analyze'
import { MediaImportContext, type StagedFile } from './context'
import { MediaImportDialog } from './MediaImportDialog'
import { UploadPanel } from './UploadPanel'

const ROUTE_KINDS: Array<[RegExp, MediaKind]> = [
  [/^\/films/, 'movie'],
  [/^\/series/, 'episode'],
  [/^\/musique/, 'music'],
  [/^\/livres-audio/, 'audiobook'],
  [/^\/livres/, 'ebook'],
  [/^\/(bibliotheque|collections|partition)/, 'score'],
  [/^\/photos/, 'photo'],
  [/^\/videos/, 'video'],
  [/^\/documents/, 'document'],
]

const SUBTITLE_EXTENSIONS = /\.(srt|vtt)$/i

export function MediaImportProvider({ children }: { children: ReactNode }) {
  const { repo, uploads } = useCloud()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [staged, setStaged] = useState<StagedFile[]>([])
  const [collectionId, setCollectionId] = useState<string>('')
  const preferred = useRef<MediaKind | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const kindFromRoute = useCallback(
    () => ROUTE_KINDS.find(([pattern]) => pattern.test(location.pathname))?.[1] ?? null,
    [location.pathname],
  )

  const patch = useCallback((id: string, changes: Partial<StagedFile>) => {
    setStaged((items) => items.map((item) => (item.id === id ? { ...item, ...changes } : item)))
  }, [])

  const addFiles = useCallback(
    (files: File[], kind?: MediaKind | null) => {
      const subtitleFiles = files.filter((file) => SUBTITLE_EXTENSIONS.test(file.name))
      const mediaFiles = files.filter((file) => !SUBTITLE_EXTENSIONS.test(file.name))
      if (mediaFiles.length === 0) {
        toast.error('Ajoutez les sous-titres en même temps que la vidéo correspondante.')
        return
      }
      const wanted = kind === undefined ? (preferred.current ?? kindFromRoute()) : kind
      const entries: StagedFile[] = mediaFiles.map((file) => ({
        id: crypto.randomUUID(),
        file,
        status: 'analyzing',
        kind: wanted,
        title: file.name,
        detail: '',
        include: true,
      }))
      setStaged((items) => [...items, ...entries])
      setOpen(true)

      // Two analyses at a time: decoding videos and PDFs is memory hungry.
      const queue = [...entries]
      const worker = async () => {
        for (let entry = queue.shift(); entry; entry = queue.shift()) {
          try {
            const analysis = await analyzeMedia(entry.file, wanted, matchSubtitles(entry.file, subtitleFiles))
            const duplicate = analysis.fingerprint
              ? repo.getSnapshot().media.find((item) => item.status === 'ready' && item.deletedAt === null && item.file.fingerprint === analysis.fingerprint)
              : undefined
            patch(entry.id, {
              status: 'ready',
              analysis,
              kind: analysis.kind,
              title: analysis.title,
              detail: analysis.seriesTitle ?? analysis.detail ?? '',
              duplicateOf: duplicate ? { id: duplicate.id, title: duplicate.title } : undefined,
              include: !duplicate,
            })
          } catch (error) {
            patch(entry.id, { status: 'error', error: error instanceof Error ? error.message : 'Analyse impossible.', include: false })
          }
        }
      }
      void Promise.all([worker(), worker()])
    },
    [kindFromRoute, patch, repo],
  )

  const browseFiles = useCallback((kind?: MediaKind | null) => {
    preferred.current = kind ?? null
    inputRef.current?.click()
  }, [])

  const openImport = useCallback((kind?: MediaKind | null) => {
    preferred.current = kind ?? null
    setOpen(true)
  }, [])

  const reset = useCallback(() => {
    setStaged([])
    setCollectionId('')
    preferred.current = null
  }, [])

  const submit = useCallback(async () => {
    const chosen = staged.filter((item) => item.include && item.status === 'ready' && item.analysis && item.kind)
    if (chosen.length === 0) return
    const seriesIds = new Map<string, string>()
    const jobs = []
    for (const item of chosen) {
      const analysis = item.analysis!
      const kind = item.kind!
      const metadata: Record<string, unknown> = { ...analysis.metadata }
      if (collectionId) metadata.collectionIds = [collectionId]
      if (kind === 'episode') {
        const seriesTitle = (item.detail || analysis.seriesTitle || 'Série sans titre').split(' · ')[0].trim()
        let seriesId = seriesIds.get(seriesTitle) ?? repo.findSeriesByTitle(seriesTitle)?.id
        if (!seriesId) {
          seriesId = (await repo.saveSeries({ title: seriesTitle, year: (metadata.year as number | undefined) ?? null })).id
        }
        seriesIds.set(seriesTitle, seriesId)
        metadata.seriesId = seriesId
      } else if (item.detail.trim()) {
        if (kind === 'music') metadata.artist = item.detail.trim()
        if (kind === 'ebook' || kind === 'audiobook') metadata.author = item.detail.trim()
        if (kind === 'score') metadata.artist = item.detail.trim()
        metadata.subtitle = item.detail.trim()
      }
      jobs.push({
        file: item.file,
        kind,
        format: analysis.format,
        mime: analysis.mime,
        title: item.title.trim() || analysis.title,
        metadata,
        thumbnail: analysis.thumbnail,
        subtitles: analysis.subtitles,
        fingerprint: analysis.fingerprint,
        allowDuplicate: Boolean(item.duplicateOf),
      })
    }
    uploads.add(jobs)
    setOpen(false)
    window.setTimeout(reset, 250)
  }, [collectionId, repo, reset, staged, uploads])

  const inPlayer = /^\/(lecture|partition|lire|ecouter)\//.test(location.pathname)
  const dragging = useWindowFileDrop(!inPlayer, (files) => addFiles(files))

  const value = useMemo(() => ({ openImport, browseFiles, addFiles }), [openImport, browseFiles, addFiles])

  // Score pages: same dialog, Scores category and optional collection.
  const scoreContext = useMemo<ImportContextValue>(
    () => ({
      openImport: (options) => {
        if (options?.collectionId) setCollectionId(options.collectionId)
        if (options?.files?.length) addFiles(options.files, 'score')
        else openImport('score')
      },
      browseFiles: (options) => {
        if (options?.collectionId) setCollectionId(options.collectionId)
        browseFiles('score')
      },
    }),
    [addFiles, browseFiles, openImport],
  )

  return (
    <MediaImportContext value={value}>
      <ImportContext value={scoreContext}>
        {children}
        <input
          ref={inputRef}
          type="file"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(event) => {
            const files = Array.from(event.target.files ?? [])
            event.target.value = ''
            if (files.length) addFiles(files)
          }}
        />
        <MediaImportDialog
          open={open}
          onOpenChange={(next) => {
            setOpen(next)
            if (!next) window.setTimeout(reset, 250)
          }}
          staged={staged}
          onChange={patch}
          onRemove={(id) => setStaged((items) => items.filter((item) => item.id !== id))}
          onBrowse={() => browseFiles(preferred.current)}
          onSubmit={() => void submit()}
          collectionId={collectionId}
          onCollectionChange={setCollectionId}
          dragging={dragging && open}
        />
        <UploadPanel onResume={(kind) => browseFiles(kind)} />
        <DropOverlay
          visible={dragging && !open}
          title="Déposez vos fichiers"
          hint="Films, musique, livres, photos, documents — plusieurs à la fois"
        />
      </ImportContext>
    </MediaImportContext>
  )
}
