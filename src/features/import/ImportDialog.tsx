import { AnimatePresence } from 'motion/react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { inputClass, SelectField } from '@/components/ui/Field'
import { ProgressBar } from '@/components/ui/Feedback'
import { cn } from '@/lib/cn'
import { useCollections, useCreateCollection } from '@/lib/data/collections'
import { describeStorageError } from '@/lib/storage/errors'
import { DropZone } from './DropZone'
import { StagedFileRow } from './StagedFileRow'
import type { useImportQueue } from './useImportQueue'

const NEW_COLLECTION = '__new__'

interface ImportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  queue: ReturnType<typeof useImportQueue>
  collectionId: string
  onCollectionChange: (collectionId: string) => void
  dragging: boolean
  onBrowse: () => void
}

export function ImportDialog({
  open,
  onOpenChange,
  queue,
  collectionId,
  onCollectionChange,
  dragging,
  onBrowse,
}: ImportDialogProps) {
  const navigate = useNavigate()
  const { data: collections = [] } = useCollections()
  const createCollection = useCreateCollection()
  const [newCollectionName, setNewCollectionName] = useState('')
  const [collectionError, setCollectionError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveProgress, setSaveProgress] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)

  const { items } = queue
  const analyzing = items.filter((item) => item.status === 'analyzing').length
  const ready = items.filter((item) => item.status === 'ready').length
  const errors = items.filter((item) => item.status === 'error').length
  const hasItems = items.length > 0
  const status =
    notice ??
    (analyzing > 0
      ? `Analyse de ${analyzing} fichier${analyzing > 1 ? 's' : ''}…`
      : errors > 0 && ready > 0
        ? `${errors} fichier${errors > 1 ? 's' : ''} en erreur ${errors > 1 ? 'seront ignorés' : 'sera ignoré'}`
        : errors > 0
          ? `${errors > 1 ? 'Ces fichiers ne peuvent' : 'Ce fichier ne peut'} pas être importé${errors > 1 ? 's' : ''}.`
          : '')

  const close = () => {
    onOpenChange(false)
    // Wait for the closing animation before discarding the selection.
    window.setTimeout(() => {
      queue.clear()
      setNotice(null)
      setNewCollectionName('')
      setCollectionError(null)
    }, 250)
  }

  const resolveCollection = async (): Promise<string[] | null> => {
    if (collectionId !== NEW_COLLECTION) return collectionId ? [collectionId] : []
    try {
      const created = await createCollection.mutateAsync(newCollectionName)
      onCollectionChange(created.id)
      return [created.id]
    } catch (error) {
      setCollectionError(describeStorageError(error))
      return null
    }
  }

  const handleImport = async () => {
    setCollectionError(null)
    setNotice(null)
    const collectionIds = await resolveCollection()
    if (!collectionIds) return

    setSaving(true)
    const { saved, savedItemIds, failed } = await queue.save(collectionIds, setSaveProgress)
    setSaving(false)

    if (saved.length === 0) {
      setNotice('Aucune partition n’a pu être importée.')
      return
    }

    const label = saved.length === 1 ? '1 partition importée' : `${saved.length} partitions importées`
    const destination =
      saved.length === 1
        ? `/partition/${saved[0].id}`
        : collectionIds[0]
          ? `/collections/${collectionIds[0]}`
          : '/bibliotheque?tri=added'
    toast.success(label, {
      action: { label: saved.length === 1 ? 'Ouvrir' : 'Afficher', onClick: () => navigate(destination) },
    })

    if (failed === 0 && errors === 0) {
      close()
    } else {
      // Keep only the files that need attention.
      for (const id of savedItemIds) queue.remove(id)
      const problems = failed + errors
      setNotice(
        `${label}. ${problems} fichier${problems > 1 ? 's n’ont pas pu être importés' : ' n’a pas pu être importé'}.`,
      )
    }
  }

  const footer = (
    <>
      <div className="mr-auto hidden min-w-0 flex-1 sm:block" aria-live="polite">
        {saving ? (
          <div className="flex max-w-64 items-center gap-3">
            <ProgressBar value={saveProgress} label="Progression de l’importation" />
            <span className="shrink-0 text-xs text-fg-2 tabular">{Math.round(saveProgress * 100)} %</span>
          </div>
        ) : (
          <p className={cn('text-[13px]', notice ? 'font-medium text-fg' : 'truncate text-fg-3')}>{status}</p>
        )}
      </div>
      {saving ? (
        <div className="flex items-center gap-3 sm:hidden" aria-hidden>
          <ProgressBar value={saveProgress} label="Progression de l’importation" />
          <span className="shrink-0 text-xs text-fg-2 tabular">{Math.round(saveProgress * 100)} %</span>
        </div>
      ) : (
        status && <p className={cn('text-[13px] sm:hidden', notice ? 'font-medium text-fg' : 'text-fg-3')}>{status}</p>
      )}
      <Button variant="secondary" onClick={close} disabled={saving} className="max-sm:h-11">
        {notice || ready === 0 ? 'Fermer' : 'Annuler'}
      </Button>
      {(ready > 0 || analyzing > 0 || saving) && (
        <Button onClick={handleImport} disabled={saving || analyzing > 0 || ready === 0} className="max-sm:h-11">
          {saving
            ? 'Importation…'
            : analyzing > 0
              ? 'Analyse en cours…'
              : ready > 1
                ? `Importer ${ready} partitions`
                : 'Importer la partition'}
        </Button>
      )}
    </>
  )

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      title="Importer des partitions"
      description={hasItems ? 'Vérifiez les titres avant de valider.' : 'Vos fichiers restent sur cet appareil.'}
      size="lg"
      dismissible={!saving}
      footer={hasItems ? footer : undefined}
      bodyClassName={hasItems ? 'pt-2' : 'pb-6'}
    >
      {!hasItems ? (
        <DropZone onBrowse={onBrowse} active={dragging} />
      ) : (
        <div>
          <div className="flex flex-col gap-3 rounded-xl bg-subtle/60 p-3 ring-1 ring-line ring-inset sm:flex-row sm:items-end">
            <SelectField
              label="Ajouter à une collection"
              value={collectionId}
              disabled={saving}
              onChange={(event) => {
                onCollectionChange(event.target.value)
                setCollectionError(null)
              }}
              containerClassName="sm:w-64"
              className="h-9 bg-canvas"
            >
              <option value="">Aucune collection</option>
              {collections.map((collection) => (
                <option key={collection.id} value={collection.id}>
                  {collection.name}
                </option>
              ))}
              <option value={NEW_COLLECTION}>Nouvelle collection…</option>
            </SelectField>
            {collectionId === NEW_COLLECTION && (
              <div className="min-w-0 flex-1">
                <label htmlFor="import-new-collection" className="sr-only">
                  Nom de la nouvelle collection
                </label>
                <input
                  id="import-new-collection"
                  autoFocus
                  value={newCollectionName}
                  maxLength={80}
                  disabled={saving}
                  placeholder="Nom de la collection"
                  aria-invalid={collectionError ? true : undefined}
                  onChange={(event) => {
                    setNewCollectionName(event.target.value)
                    setCollectionError(null)
                  }}
                  className={cn(inputClass, 'h-9')}
                />
              </div>
            )}
          </div>
          {collectionError && (
            <p role="alert" className="mt-2 text-xs font-medium text-fg">
              {collectionError}
            </p>
          )}

          <ul className="mt-1 divide-y divide-line">
            <AnimatePresence initial={false}>
              {items.map((item) => (
                <StagedFileRow
                  key={item.id}
                  item={item}
                  locked={saving}
                  showApplyArtist={items.length > 1}
                  onEdit={(patch) => queue.edit(item.id, patch)}
                  onApplyArtist={() => queue.applyArtistToAll(item.artist)}
                  onRemove={() => queue.remove(item.id)}
                />
              ))}
            </AnimatePresence>
          </ul>

          {!saving && <DropZone compact onBrowse={onBrowse} active={dragging} className="mt-2" />}
        </div>
      )}
    </Dialog>
  )
}
