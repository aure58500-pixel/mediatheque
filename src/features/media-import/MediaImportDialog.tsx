import { AlertCircle, CopyCheck, FilePlus2, Upload, X } from 'lucide-react'
import { AnimatePresence, m } from 'motion/react'
import { useEffect, useMemo, useState } from 'react'
import { Button, IconButton } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { inputClass, SelectField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Feedback'
import { Switch } from '@/components/ui/Switch'
import { cn } from '@/lib/cn'
import { useLibrary } from '@/lib/cloud/context'
import { formatBytes } from '@/lib/format'
import { KINDS, KIND_ORDER } from '@/lib/media/kinds'
import { FORMATS } from '@/shared/formats'
import { KIND_FORMATS, type MediaKind } from '@/shared/kinds'
import type { StagedFile } from './context'

interface MediaImportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  staged: StagedFile[]
  onChange: (id: string, changes: Partial<StagedFile>) => void
  onRemove: (id: string) => void
  onBrowse: () => void
  onSubmit: () => void
  collectionId: string
  onCollectionChange: (id: string) => void
  dragging: boolean
}

const DETAIL_PLACEHOLDER: Partial<Record<MediaKind, string>> = {
  music: 'Artiste',
  episode: 'Série',
  ebook: 'Auteur',
  audiobook: 'Auteur',
  score: 'Compositeur ou artiste',
}

function useBlobUrl(blob: Blob | null | undefined) {
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob])
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url)
  }, [url])
  return url
}

function StagedRow({ item, onChange, onRemove }: { item: StagedFile; onChange: (changes: Partial<StagedFile>) => void; onRemove: () => void }) {
  const thumbnail = useBlobUrl(item.analysis?.thumbnail)
  const format = item.analysis?.format
  const kinds = format ? KIND_ORDER.filter((kind) => KIND_FORMATS[kind].includes(format)) : []
  const Icon = item.kind ? KINDS[item.kind].icon : FilePlus2
  const placeholder = item.kind ? DETAIL_PLACEHOLDER[item.kind] : undefined

  return (
    <m.li
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.2 }}
      className={cn('flex gap-3 py-3', !item.include && item.status === 'ready' && 'opacity-60')}
    >
      <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-subtle text-fg-3 ring-1 ring-line ring-inset">
        {item.status === 'analyzing' ? (
          <Spinner size={18} label="Analyse" />
        ) : thumbnail ? (
          <img src={thumbnail} alt="" className="h-full w-full object-cover" />
        ) : item.status === 'error' ? (
          <AlertCircle size={20} strokeWidth={1.5} />
        ) : (
          <Icon size={20} strokeWidth={1.5} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        {item.status === 'ready' ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              aria-label="Titre"
              value={item.title}
              maxLength={300}
              onChange={(event) => onChange({ title: event.target.value })}
              className={cn(inputClass, 'h-9 w-full sm:w-auto sm:min-w-0 sm:flex-1')}
            />
            {placeholder && (
              <input
                aria-label={placeholder}
                placeholder={placeholder}
                value={item.detail}
                maxLength={300}
                onChange={(event) => onChange({ detail: event.target.value })}
                className={cn(inputClass, 'h-9 sm:w-44')}
              />
            )}
            <SelectField
              label="Catégorie"
              hideLabel
              value={item.kind ?? ''}
              onChange={(event) => onChange({ kind: event.target.value as MediaKind })}
              containerClassName="sm:w-36"
              className="h-9"
            >
              {kinds.map((kind) => (
                <option key={kind} value={kind}>
                  {KINDS[kind].singular}
                </option>
              ))}
            </SelectField>
          </div>
        ) : (
          <p className="truncate pt-1 text-sm font-medium text-fg">{item.file.name}</p>
        )}
        <p className="mt-1.5 truncate text-xs text-fg-3">
          {formatBytes(item.file.size)}
          {format && ` · ${FORMATS[format].label}`}
          {item.status === 'analyzing' && ' · analyse en cours…'}
          {item.analysis?.subtitles.length ? ` · ${item.analysis.subtitles.length} sous-titre${item.analysis.subtitles.length > 1 ? 's' : ''}` : ''}
        </p>
        {item.status === 'error' && <p className="mt-1 text-xs font-medium text-fg">{item.error}</p>}
        {item.analysis?.notes.map((note) => (
          <p key={note} className="mt-1 text-xs text-fg-2">
            {note}
          </p>
        ))}
        {item.duplicateOf && (
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-2 text-xs text-fg-2">
            <CopyCheck size={14} strokeWidth={1.5} className="shrink-0" />
            <span className="min-w-0 flex-1 basis-48 break-words">Déjà dans votre médiathèque : « {item.duplicateOf.title} »</span>
            <label className="ml-auto flex shrink-0 items-center gap-2">
              Importer quand même
              <Switch checked={item.include} onCheckedChange={(include) => onChange({ include })} aria-label="Importer quand même" />
            </label>
          </div>
        )}
      </div>
      <IconButton label="Retirer" size="sm" onClick={onRemove} icon={<X size={16} strokeWidth={1.5} />} className="-mr-1 shrink-0" />
    </m.li>
  )
}

export function MediaImportDialog({
  open,
  onOpenChange,
  staged,
  onChange,
  onRemove,
  onBrowse,
  onSubmit,
  collectionId,
  onCollectionChange,
  dragging,
}: MediaImportDialogProps) {
  const { collections } = useLibrary()
  const [submitting, setSubmitting] = useState(false)
  const analyzing = staged.filter((item) => item.status === 'analyzing').length
  const ready = staged.filter((item) => item.status === 'ready' && item.include).length
  const totalBytes = staged.filter((item) => item.include).reduce((sum, item) => sum + item.file.size, 0)

  const footer = (
    <>
      <p className="mr-auto text-[13px] text-fg-3" aria-live="polite">
        {analyzing > 0
          ? `Analyse de ${analyzing} fichier${analyzing > 1 ? 's' : ''}…`
          : ready > 0
            ? `${ready} fichier${ready > 1 ? 's' : ''} · ${formatBytes(totalBytes)}`
            : 'Aucun fichier à importer'}
      </p>
      <Button variant="secondary" onClick={() => onOpenChange(false)} className="max-sm:h-11">
        Annuler
      </Button>
      <Button
        disabled={ready === 0 || analyzing > 0 || submitting}
        className="max-sm:h-11"
        onClick={() => {
          setSubmitting(true)
          onSubmit()
          window.setTimeout(() => setSubmitting(false), 500)
        }}
      >
        <Upload size={16} strokeWidth={1.75} />
        {ready > 1 ? `Importer ${ready} fichiers` : 'Importer'}
      </Button>
    </>
  )

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Importer dans votre médiathèque"
      description="Les fichiers partent directement vers votre espace privé Google Cloud, chiffrés en transit et au repos."
      size="xl"
      footer={staged.length ? footer : undefined}
      bodyClassName={staged.length ? 'pt-1' : 'pb-6'}
    >
      {staged.length === 0 ? (
        <button
          type="button"
          onClick={onBrowse}
          className={cn(
            'flex w-full flex-col items-center justify-center rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center transition-colors hover:border-fg-3 hover:bg-surface',
            dragging && 'border-fg bg-subtle',
          )}
        >
          <span className="flex size-12 items-center justify-center rounded-full bg-subtle text-fg-2 ring-1 ring-line ring-inset">
            <Upload size={21} strokeWidth={1.5} />
          </span>
          <span className="mt-5 text-[15px] font-medium text-fg">Glissez-déposez vos fichiers ici</span>
          <span className="mt-1 text-sm text-fg-2">
            ou <span className="font-medium text-fg underline decoration-line-strong underline-offset-4">parcourez vos fichiers</span>
          </span>
          <span className="mt-4 max-w-md text-xs text-balance text-fg-3">
            Vidéos MP4, MKV, MOV, WebM · musique et livres audio MP3, M4A, M4B, FLAC · PDF, EPUB · photos · documents · sous-titres SRT
            et VTT avec leur vidéo. Envois repris après une coupure.
          </span>
        </button>
      ) : (
        <div>
          <SelectField
            label="Ajouter à une collection (facultatif)"
            value={collectionId}
            onChange={(event) => onCollectionChange(event.target.value)}
            containerClassName="sm:w-72"
            className="h-9"
          >
            <option value="">Aucune collection</option>
            {collections.map((collection) => (
              <option key={collection.id} value={collection.id}>
                {collection.name}
              </option>
            ))}
          </SelectField>
          <ul className="mt-2 divide-y divide-line">
            <AnimatePresence initial={false}>
              {staged.map((item) => (
                <StagedRow key={item.id} item={item} onChange={(changes) => onChange(item.id, changes)} onRemove={() => onRemove(item.id)} />
              ))}
            </AnimatePresence>
          </ul>
          <button
            type="button"
            onClick={onBrowse}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong px-4 py-3 text-sm text-fg-2 transition-colors hover:border-fg-3 hover:bg-subtle hover:text-fg"
          >
            <FilePlus2 size={17} strokeWidth={1.5} />
            Ajouter d’autres fichiers
          </button>
        </div>
      )}
    </Dialog>
  )
}
