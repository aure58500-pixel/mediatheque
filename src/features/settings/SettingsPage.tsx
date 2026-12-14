import { useQueryClient } from '@tanstack/react-query'
import { Monitor, Moon, Rabbit, Sun, Turtle } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/Dialog'
import { SelectField } from '@/components/ui/Field'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { Slider } from '@/components/ui/Slider'
import { Switch } from '@/components/ui/Switch'
import { describeSpeed, formatSpeed } from '@/features/reader/speed'
import { ShortcutsList } from '@/features/reader/ShortcutsDialog'
import { wakeLockSupported } from '@/features/reader/useWakeLock'
import { SORT_OPTIONS } from '@/features/scores/filters'
import { cn } from '@/lib/cn'
import { APP_NAME, APP_VERSION } from '@/lib/config'
import { useCollections } from '@/lib/data/collections'
import { useScores } from '@/lib/data/scores'
import { formatBytes, formatScoreCount } from '@/lib/format'
import { useDocumentTitle, useMediaQuery } from '@/lib/hooks'
import { useSettings } from '@/lib/settings/hooks'
import {
  AUTO_HIDE_DELAYS,
  COUNTDOWNS,
  resetSettings,
  SPEED_MAX,
  SPEED_MIN,
  SPEED_STEP,
  updateSettings,
  type SortKey,
} from '@/lib/settings/store'
import { useStorage } from '@/lib/storage/context'
import { describeStorageError } from '@/lib/storage/errors'
import { exportLibrary, readBackup, restoreLocally } from '@/lib/backup/backup'
import { useOptionalCloud } from '@/lib/cloud/context'
import { downloadBlob } from '@/lib/download'

// Loaded only in cloud mode, so the local version never downloads the Firebase SDK.
const CloudSettingsGroups = lazy(() => import('./CloudSettings').then((module) => ({ default: module.CloudSettingsGroups })))

export function SettingsPage() {
  useDocumentTitle('Paramètres')
  const settings = useSettings()
  const reader = settings.reader
  const finePointer = useMediaQuery('(hover: hover) and (pointer: fine)')
  const cloud = useOptionalCloud()

  return (
    <div className="max-w-3xl space-y-12">
      <PageHeader
        title="Paramètres"
        subtitle={cloud ? 'Les préférences suivent votre compte sur tous vos appareils.' : 'Les préférences sont enregistrées sur cet appareil.'}
      />

      <Group title="Apparence">
        <Row title="Thème" description="« Automatique » suit le réglage de votre appareil.">
          <SegmentedControl
            label="Thème"
            value={settings.theme}
            onValueChange={(theme) => updateSettings({ theme })}
            options={[
              { value: 'light', label: <><Sun size={15} strokeWidth={1.5} />Clair</> },
              { value: 'dark', label: <><Moon size={15} strokeWidth={1.5} />Sombre</> },
              { value: 'system', label: <><Monitor size={15} strokeWidth={1.5} />Automatique</> },
            ]}
          />
        </Row>
      </Group>

      <Group title="Bibliothèque">
        <Row title="Affichage par défaut" description="Utilisé par la bibliothèque, les favoris et les collections.">
          <SegmentedControl
            label="Affichage de la bibliothèque"
            value={settings.libraryView}
            onValueChange={(libraryView) => updateSettings({ libraryView })}
            options={[
              { value: 'grid', label: 'Grille' },
              { value: 'list', label: 'Liste' },
            ]}
          />
        </Row>
        <Row title="Tri par défaut">
          <SelectField
            label="Tri par défaut"
            hideLabel
            value={settings.librarySort}
            onChange={(event) => updateSettings({ librarySort: event.target.value as SortKey })}
            containerClassName="w-full sm:w-60"
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectField>
        </Row>
      </Group>

      <Group title="Lecteur">
        <Row
          title="Vitesse de défilement par défaut"
          description={`Environ ${describeSpeed(reader.defaultSpeed)}. Chaque partition mémorise ensuite sa propre vitesse.`}
          stacked
        >
          <div className="flex items-center gap-3">
            <Turtle size={18} strokeWidth={1.5} className="shrink-0 text-fg-3" aria-hidden />
            <Slider
              label="Vitesse de défilement par défaut"
              valueText={`${formatSpeed(reader.defaultSpeed)}, environ ${describeSpeed(reader.defaultSpeed)}`}
              min={SPEED_MIN}
              max={SPEED_MAX}
              step={SPEED_STEP}
              value={reader.defaultSpeed}
              onValueChange={(defaultSpeed) => updateSettings({ reader: { defaultSpeed } })}
            />
            <Rabbit size={18} strokeWidth={1.5} className="shrink-0 text-fg-3" aria-hidden />
            <span className="w-10 shrink-0 text-right text-sm font-semibold tabular">{formatSpeed(reader.defaultSpeed)}</span>
          </div>
        </Row>
        <Row title="Compte à rebours" description="Le temps de prendre votre guitare avant que la partition ne défile.">
          <SegmentedControl
            label="Compte à rebours avant le défilement"
            value={String(reader.countdown)}
            onValueChange={(value) => updateSettings({ reader: { countdown: Number(value) } })}
            options={COUNTDOWNS.map((value) => ({ value: String(value), label: value === 0 ? 'Aucun' : `${value} s` }))}
          />
        </Row>
        <Row title="Ajustement des pages" description="Pleine largeur pour lire de loin, page entière pour tout voir d’un coup d’œil.">
          <SegmentedControl
            label="Ajustement des pages"
            value={reader.fitMode}
            onValueChange={(fitMode) => updateSettings({ reader: { fitMode } })}
            options={[
              { value: 'width', label: 'Largeur' },
              { value: 'page', label: 'Page entière' },
            ]}
          />
        </Row>
        <Row
          title="Pages en mode sombre"
          description="Inversées : notes claires sur fond sombre, moins éblouissant sur scène ou le soir."
        >
          <SegmentedControl
            label="Apparence des pages en mode sombre"
            value={reader.darkPages}
            onValueChange={(darkPages) => updateSettings({ reader: { darkPages } })}
            options={[
              { value: 'original', label: 'Originales' },
              { value: 'inverted', label: 'Inversées' },
            ]}
          />
        </Row>
        <Row
          title="Masquer les commandes automatiquement"
          description={
            finePointer
              ? 'Elles réapparaissent dès que vous bougez la souris.'
              : 'Touchez la partition pour les faire réapparaître.'
          }
        >
          <Switch
            aria-label="Masquer les commandes automatiquement"
            checked={reader.autoHideControls}
            onCheckedChange={(autoHideControls) => updateSettings({ reader: { autoHideControls } })}
          />
        </Row>
        <Row title="Délai avant masquage" disabled={!reader.autoHideControls}>
          <SegmentedControl
            label="Délai avant masquage des commandes"
            disabled={!reader.autoHideControls}
            value={String(reader.autoHideDelay)}
            onValueChange={(value) => updateSettings({ reader: { autoHideDelay: Number(value) } })}
            options={AUTO_HIDE_DELAYS.map((value) => ({ value: String(value), label: `${value} s` }))}
          />
        </Row>
        <Row title="Reprendre à la dernière position" description="Rouvre chaque partition là où vous l’aviez laissée.">
          <Switch
            aria-label="Reprendre à la dernière position"
            checked={reader.resumePosition}
            onCheckedChange={(resumePosition) => updateSettings({ reader: { resumePosition } })}
          />
        </Row>
        <Row
          title="Garder l’écran allumé"
          description={
            wakeLockSupported
              ? 'Empêche la mise en veille pendant la lecture.'
              : 'Non pris en charge par ce navigateur (une connexion HTTPS est nécessaire).'
          }
          disabled={!wakeLockSupported}
        >
          <Switch
            aria-label="Garder l’écran allumé pendant la lecture"
            disabled={!wakeLockSupported}
            checked={wakeLockSupported && reader.keepAwake}
            onCheckedChange={(keepAwake) => updateSettings({ reader: { keepAwake } })}
          />
        </Row>
      </Group>

      <Group title="Raccourcis du lecteur" className="hidden can-hover:block">
        <div className="px-5 sm:px-6">
          <ShortcutsList />
        </div>
      </Group>

      {cloud ? (
        <Suspense fallback={null}>
          <CloudSettingsGroups />
        </Suspense>
      ) : (
        <>
          <StorageGroup />
          <BackupGroup />
        </>
      )}

      <Group title="À propos">
        <Row
          title={APP_NAME}
          description={
            cloud
              ? `Version ${APP_VERSION} · Vos fichiers sont dans votre espace privé Google Cloud (Paris).`
              : `Version ${APP_VERSION} · Vos partitions ne quittent jamais cet appareil.`
          }
        >
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              resetSettings()
              toast.success('Préférences réinitialisées')
            }}
          >
            Réinitialiser les préférences
          </Button>
        </Row>
      </Group>
    </div>
  )
}

function StorageGroup() {
  const storage = useStorage()
  const queryClient = useQueryClient()
  const { data: scoreCount = 0 } = useScores((scores) => scores.length)
  const { data: collectionCount = 0 } = useCollections((collections) => collections.length)
  const [estimate, setEstimate] = useState<{ usage: number; quota: number } | null>(null)
  const [persisted, setPersisted] = useState<boolean | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [clearing, setClearing] = useState(false)
  const canPersist = typeof navigator.storage?.persist === 'function'

  useEffect(() => {
    let cancelled = false
    navigator.storage
      ?.estimate?.()
      .then((value) => {
        if (!cancelled) setEstimate({ usage: value.usage ?? 0, quota: value.quota ?? 0 })
      })
      .catch(() => undefined)
    navigator.storage
      ?.persisted?.()
      .then((value) => {
        if (!cancelled) setPersisted(value)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [scoreCount])

  const requestPersistence = async () => {
    try {
      const granted = await navigator.storage.persist()
      setPersisted(granted)
      if (granted) toast.success('Vos partitions sont protégées contre l’effacement automatique')
      else toast.error('Le navigateur a refusé la demande. Ajoutez le site à vos favoris ou à l’écran d’accueil, puis réessayez.')
    } catch {
      toast.error('Le navigateur n’a pas pu traiter la demande.')
    }
  }

  const clearAll = async () => {
    setClearing(true)
    try {
      await storage.clear()
      queryClient.removeQueries({ queryKey: ['thumbnail'] })
      await queryClient.invalidateQueries()
      setConfirming(false)
      toast.success('Toutes les partitions et collections ont été supprimées')
    } catch (error) {
      toast.error(describeStorageError(error))
    } finally {
      setClearing(false)
    }
  }

  return (
    <Group title="Stockage">
      <Row
        title="Données enregistrées"
        description={`${formatScoreCount(scoreCount)} · ${collectionCount} collection${collectionCount > 1 ? 's' : ''}`}
      >
        <p className="text-sm text-fg-2 tabular sm:text-right">
          {estimate ? (
            <>
              <span className="font-medium text-fg">{formatBytes(estimate.usage)}</span> utilisés
              {estimate.quota > 0 && <span className="block text-xs text-fg-3">sur {formatBytes(estimate.quota)} disponibles</span>}
            </>
          ) : (
            '—'
          )}
        </p>
      </Row>
      {canPersist && (
        <Row
          title="Protection contre l’effacement"
          description="Sans cette protection, le navigateur peut supprimer les données d’un site peu utilisé lorsque l’espace manque."
        >
          {persisted ? (
            <span className="inline-flex h-8 items-center rounded-full bg-subtle px-3 text-[13px] font-medium ring-1 ring-line ring-inset">
              Activée
            </span>
          ) : (
            <Button variant="secondary" size="sm" onClick={requestPersistence} disabled={persisted === null}>
              Activer
            </Button>
          )}
        </Row>
      )}
      <Row
        title="Supprimer toutes les données"
        description="Efface définitivement les partitions, leurs fichiers et les collections de cet appareil."
      >
        <Button variant="secondary" size="sm" onClick={() => setConfirming(true)} disabled={scoreCount + collectionCount === 0}>
          Tout supprimer…
        </Button>
      </Row>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Supprimer toutes les données ?"
        description={`${formatScoreCount(scoreCount)} et ${collectionCount} collection${collectionCount > 1 ? 's' : ''} seront définitivement effacées de cet appareil. Cette action est irréversible.`}
        confirmLabel="Tout supprimer"
        pending={clearing}
        onConfirm={clearAll}
      />
    </Group>
  )
}

/** Local library: portable ZIP backup (export, verified restore) — also the way to move it to the cloud version. */
function BackupGroup() {
  const storage = useStorage()
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)

  const exportAll = async () => {
    setBusy('Préparation de la sauvegarde…')
    try {
      const blob = await exportLibrary(storage, (done, total) => setBusy(`Sauvegarde ${done} / ${total}…`))
      downloadBlob(blob, `portee-sauvegarde-${new Date().toISOString().slice(0, 10)}.zip`)
      toast.success('Sauvegarde téléchargée')
    } catch (error) {
      toast.error(describeStorageError(error))
    } finally {
      setBusy(null)
    }
  }

  const restore = async (file: File) => {
    setBusy('Vérification de la sauvegarde…')
    try {
      const backup = await readBackup(file)
      const { restored, skipped } = await restoreLocally(storage, backup, (done, total) => setBusy(`Restauration ${done} / ${total}…`))
      await queryClient.invalidateQueries()
      toast.success(`${restored} partition${restored > 1 ? 's' : ''} restaurée${restored > 1 ? 's' : ''}${skipped ? `, ${skipped} déjà présente${skipped > 1 ? 's' : ''}` : ''}`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : describeStorageError(error))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Group title="Sauvegarde">
      <Row title="Exporter la bibliothèque" description={busy ?? 'Un fichier .zip avec toutes les partitions, miniatures, collections, favoris et positions de lecture.'}>
        <Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => void exportAll()}>
          Exporter…
        </Button>
      </Row>
      <Row title="Restaurer une sauvegarde" description="Chaque fichier est vérifié (SHA-256) ; les partitions déjà présentes sont ignorées.">
        <Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => input.current?.click()}>
          Choisir le fichier…
        </Button>
        <input
          ref={input}
          type="file"
          accept=".zip,application/zip"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void restore(file)
          }}
        />
      </Row>
    </Group>
  )
}

export function Group({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={className}>
      <h2 className="mb-3 px-1 text-[13px] font-medium tracking-[0.02em] text-fg-3">{title}</h2>
      <div className="divide-y divide-line overflow-hidden rounded-2xl bg-canvas ring-1 ring-line ring-inset">{children}</div>
    </section>
  )
}

export function Row({
  title,
  description,
  children,
  stacked,
  disabled,
}: {
  title: string
  description?: string
  children: ReactNode
  stacked?: boolean
  disabled?: boolean
}) {
  return (
    <div
      className={cn(
        'flex gap-4 px-5 py-4 sm:px-6',
        stacked ? 'flex-col' : 'flex-col sm:flex-row sm:items-center sm:justify-between',
        disabled && 'opacity-60',
      )}
    >
      <div className="min-w-0 sm:max-w-md">
        <p className="text-[15px] font-medium text-fg">{title}</p>
        {description && <p className="mt-0.5 text-[13px] leading-relaxed text-fg-2">{description}</p>}
      </div>
      <div className={cn('shrink-0', stacked && 'w-full')}>{children}</div>
    </div>
  )
}
