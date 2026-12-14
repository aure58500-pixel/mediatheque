import { CircleAlert, CircleCheck, Copy, FileText, ImageIcon, X } from 'lucide-react'
import { m } from 'motion/react'
import { IconButton } from '@/components/ui/Button'
import { inputClass } from '@/components/ui/Field'
import { ProgressBar, Spinner } from '@/components/ui/Feedback'
import { cn } from '@/lib/cn'
import { formatBytes, formatPages } from '@/lib/format'
import type { StagedItem } from './useImportQueue'

interface StagedFileRowProps {
  item: StagedItem
  locked: boolean
  showApplyArtist: boolean
  onEdit: (patch: { title?: string; artist?: string }) => void
  onApplyArtist: () => void
  onRemove: () => void
}

export function StagedFileRow({ item, locked, showApplyArtist, onEdit, onApplyArtist, onRemove }: StagedFileRowProps) {
  const editable = !locked && (item.status === 'ready' || item.status === 'analyzing')
  const titleId = `${item.id}-title`
  const artistId = `${item.id}-artist`

  return (
    <m.li
      layout="position"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0, marginTop: 0, marginBottom: 0, paddingTop: 0, paddingBottom: 0 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className="flex gap-4 overflow-hidden py-4"
    >
      <Thumbnail item={item} />

      <div className="min-w-0 flex-1">
        {item.status === 'error' ? (
          <div className="pt-0.5">
            <p className="truncate text-sm font-medium text-fg">{item.file.name}</p>
            <p role="alert" className="mt-0.5 text-[13px] leading-snug text-fg-2">
              {item.error}
            </p>
          </div>
        ) : (
          <>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <label htmlFor={titleId} className="mb-1 block text-xs font-medium text-fg-3">
                  Titre
                </label>
                <input
                  id={titleId}
                  value={item.title}
                  disabled={!editable}
                  maxLength={160}
                  onChange={(event) => onEdit({ title: event.target.value })}
                  className={cn(inputClass, 'h-9')}
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label htmlFor={artistId} className="block text-xs font-medium text-fg-3">
                    Artiste
                  </label>
                  {showApplyArtist && editable && item.artist.trim() && (
                    <button
                      type="button"
                      onClick={onApplyArtist}
                      className="text-xs font-medium text-fg-2 underline-offset-2 hover:text-fg hover:underline"
                    >
                      Appliquer à tous
                    </button>
                  )}
                </div>
                <input
                  id={artistId}
                  value={item.artist}
                  disabled={!editable}
                  maxLength={120}
                  placeholder="Facultatif"
                  onChange={(event) => onEdit({ artist: event.target.value })}
                  className={cn(inputClass, 'h-9')}
                />
              </div>
            </div>
            <StatusLine item={item} />
          </>
        )}
      </div>

      <IconButton
        label={`Retirer ${item.file.name}`}
        size="sm"
        noTooltip
        disabled={locked}
        onClick={onRemove}
        className={cn('-mr-1.5 shrink-0', (item.status === 'saving' || item.status === 'saved') && 'invisible')}
        icon={<X size={16} strokeWidth={1.5} />}
      />
    </m.li>
  )
}

function Thumbnail({ item }: { item: StagedItem }) {
  const isPdf = item.analysis?.kind === 'pdf' || /\.pdf$/i.test(item.file.name)
  if (item.status === 'error') {
    return (
      <div className="flex w-14 shrink-0 justify-center sm:w-16">
        <div className="flex size-10 items-center justify-center rounded-full bg-subtle text-fg-2 ring-1 ring-line ring-inset">
          <CircleAlert size={18} strokeWidth={1.5} />
        </div>
      </div>
    )
  }
  return (
    <div className="relative aspect-[3/4] w-14 shrink-0 overflow-hidden rounded-md bg-subtle ring-1 ring-line sm:w-16">
      {item.thumbnailUrl ? (
        <img
          src={item.thumbnailUrl}
          alt=""
          className="h-full w-full bg-paper object-cover object-top animate-fade-in dark:brightness-[0.92]"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-fg-3">
          {item.status === 'analyzing' ? (
            <Spinner size={16} />
          ) : isPdf ? (
            <FileText size={18} strokeWidth={1.5} />
          ) : (
            <ImageIcon size={18} strokeWidth={1.5} />
          )}
        </div>
      )}
      {item.status === 'saved' && (
        <div className="absolute inset-0 flex items-center justify-center bg-canvas/70 animate-fade-in">
          <CircleCheck size={22} strokeWidth={1.75} className="text-fg" />
        </div>
      )}
    </div>
  )
}

function StatusLine({ item }: { item: StagedItem }) {
  if (item.status === 'analyzing') {
    return (
      <div className="mt-2.5 flex items-center gap-3">
        <ProgressBar value={item.progress} label={`Analyse de ${item.file.name}`} className="max-w-48" />
        <span className="shrink-0 text-xs text-fg-3 tabular">Analyse… {Math.round(item.progress * 100)} %</span>
      </div>
    )
  }

  const analysis = item.analysis
  const details = analysis
    ? [analysis.kind === 'pdf' ? 'PDF' : analysis.mime === 'image/png' ? 'PNG' : 'JPG', formatPages(analysis.pageCount), formatBytes(analysis.original.size)]
    : [formatBytes(item.file.size)]

  return (
    <div className="mt-2 space-y-1">
      <p className="flex items-center gap-1.5 text-xs text-fg-3">
        {item.status === 'saving' && <Spinner size={12} />}
        {item.status === 'saved' && <CircleCheck size={13} strokeWidth={1.75} className="text-fg" />}
        <span className="truncate">
          {item.status === 'saving' ? 'Enregistrement… · ' : item.status === 'saved' ? 'Importée · ' : ''}
          {details.join(' · ')}
        </span>
      </p>
      {(item.duplicateOf || item.duplicateInBatch) && item.status === 'ready' && (
        <p className="flex items-center gap-1.5 text-xs font-medium text-fg-2">
          <Copy size={13} strokeWidth={1.75} className="shrink-0" />
          <span className="truncate">
            {item.duplicateInBatch
              ? 'Ce fichier figure deux fois dans la sélection.'
              : `Déjà dans votre bibliothèque (« ${item.duplicateOf} »).`}
          </span>
        </p>
      )}
    </div>
  )
}
