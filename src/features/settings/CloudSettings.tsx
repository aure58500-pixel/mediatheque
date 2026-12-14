/** Settings specific to the cloud library: account, storage, migration, backups. */
import { Cloud, LogOut } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/Button'
import { ProgressBar } from '@/components/ui/Feedback'
import { backupSource, localSource, migrateToCloud, type MigrationResult, type MigrationSource } from '@/features/migration/migrateToCloud'
import { readBackup } from '@/lib/backup/backup'
import { useAuth } from '@/lib/cloud/authContext'
import { CloudScoreStorage } from '@/lib/cloud/CloudScoreStorage'
import { clearFileCache } from '@/lib/cloud/files'
import { resumableUpload } from '@/lib/cloud/resumableUpload'
import { storageEndpoint } from '@/lib/cloud/config'
import { getFirebase } from '@/lib/cloud/firebase'
import { useCloud, useLibrary } from '@/lib/cloud/context'
import { downloadBlob } from '@/lib/download'
import { formatBytes, formatScoreCount } from '@/lib/format'
import { useStorage } from '@/lib/storage/context'
import { Group, Row } from './SettingsPage'

function AccountGroup() {
  const { user } = useCloud()
  const { profile } = useLibrary()
  const { signOut } = useAuth()
  return (
    <Group title="Compte">
      <Row title={profile?.displayName ?? user.displayName ?? 'Compte Google'} description={user.email ?? undefined}>
        <Button variant="secondary" size="sm" onClick={() => void signOut()}>
          <LogOut size={15} strokeWidth={1.5} /> Se déconnecter
        </Button>
      </Row>
    </Group>
  )
}

function StorageGroup() {
  const { profile, media } = useLibrary()
  const trashed = media.filter((item) => item.deletedAt !== null && item.status === 'ready').length
  return (
    <Group title="Stockage Google Cloud">
      <Row title="Espace utilisé" description="Fichiers originaux stockés dans votre bucket privé (région europe-west9, Paris).">
        <p className="text-sm tabular sm:text-right">
          <span className="font-medium text-fg">{formatBytes(profile?.usage.bytes ?? 0)}</span>
          <span className="block text-xs text-fg-3">{profile?.usage.files ?? 0} fichiers</span>
        </p>
      </Row>
      <Row title="Corbeille" description="Les éléments supprimés y restent 30 jours, puis leurs fichiers sont effacés.">
        <Button asChild variant="secondary" size="sm">
          <Link to="/corbeille">Ouvrir{trashed ? ` (${trashed})` : ''}</Link>
        </Button>
      </Row>
      <Row title="Cache de cet appareil" description="Miniatures gardées hors ligne pour un affichage instantané.">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void clearFileCache().then(() => toast.success('Cache vidé'))}
        >
          Vider le cache
        </Button>
      </Row>
    </Group>
  )
}

function MigrationGroup() {
  const { repo, uploads } = useCloud()
  const scoreStorage = useStorage() as CloudScoreStorage
  const [local, setLocal] = useState<MigrationSource | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number; title: string } | null>(null)
  const [result, setResult] = useState<MigrationResult | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    localSource()
      .then((source) => setLocal(source.items.length ? source : null))
      .catch(() => setLocal(null))
  }, [])

  const run = async (source: MigrationSource) => {
    setResult(null)
    setProgress({ done: 0, total: source.items.length, title: '' })
    try {
      const outcome = await migrateToCloud(source, repo, scoreStorage instanceof CloudScoreStorage ? scoreStorage : new CloudScoreStorage(repo, uploads), (done, total, title) =>
        setProgress({ done, total, title }),
      )
      setResult(outcome)
      if (outcome.failed.length === 0) toast.success(`${outcome.migrated} partition${outcome.migrated > 1 ? 's' : ''} copiée${outcome.migrated > 1 ? 's' : ''} dans votre compte`)
      else toast.error(`${outcome.failed.length} partition${outcome.failed.length > 1 ? 's' : ''} non copiée${outcome.failed.length > 1 ? 's' : ''} : relancez la migration.`)
    } finally {
      setProgress(null)
    }
  }

  return (
    <Group title="Migration et sauvegardes">
      <Row
        title="Partitions de cet appareil"
        description={
          local
            ? `${formatScoreCount(local.items.length)} ${local.items.length > 1 ? 'enregistrées' : 'enregistrée'} dans ce navigateur : copie dans votre compte, vérifiée, sans rien effacer de l’appareil.`
            : 'Aucune partition locale dans ce navigateur.'
        }
      >
        <Button variant="secondary" size="sm" disabled={!local || progress !== null} onClick={() => local && void run(local)}>
          Copier dans mon compte
        </Button>
      </Row>
      <Row title="Importer une sauvegarde" description="Fichier .zip exporté depuis la version locale de Portée (par exemple depuis GitHub Pages).">
        <Button variant="secondary" size="sm" disabled={progress !== null} onClick={() => fileInput.current?.click()}>
          Choisir le fichier…
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept=".zip,application/zip"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (!file) return
            readBackup(file)
              .then((backup) => run(backupSource(backup)))
              .catch((error: unknown) => toast.error(error instanceof Error ? error.message : 'Sauvegarde illisible.'))
          }}
        />
      </Row>
      {(progress || result) && (
        <div className="px-5 py-4 sm:px-6">
          {progress && (
            <>
              <ProgressBar value={progress.total ? progress.done / progress.total : 0} label="Migration" />
              <p className="mt-2 truncate text-[13px] text-fg-2">
                {progress.done} / {progress.total} · {progress.title}
              </p>
            </>
          )}
          {result && (
            <p className="text-[13px] text-fg-2">
              {result.migrated} copiée{result.migrated > 1 ? 's' : ''}, {result.skipped} déjà présente{result.skipped > 1 ? 's' : ''}
              {result.failed.length > 0 && `, ${result.failed.length} en échec (${result.failed.map((entry) => `${entry.title} : ${entry.reason}`).join(' ; ')})`}.
            </p>
          )}
        </div>
      )}
      <MetadataBackupRow />
    </Group>
  )
}

/** Exports every metadata document (titles, progress, playlists…) as JSON: downloaded and kept in Cloud Storage. */
function MetadataBackupRow() {
  const { repo, user } = useCloud()
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      const snapshot = repo.getSnapshot()
      const payload = {
        app: 'portee',
        kind: 'metadata',
        version: 1,
        createdAt: Date.now(),
        media: snapshot.media,
        collections: snapshot.collections,
        playlists: snapshot.playlists,
        series: snapshot.series,
        settings: snapshot.profile?.settings ?? {},
      }
      const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' })
      // One file per export (the copies kept in Cloud Storage are never overwritten).
      const name = `metadonnees-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`
      downloadBlob(blob, `portee-${name}`)
      await resumableUpload({
        endpoint: storageEndpoint(),
        bucket: getFirebase().bucket,
        path: `users/${user.uid}/metadata/${name}`,
        file: blob,
        contentType: 'application/json',
        getToken: (force) => user.getIdToken(force),
      })
      toast.success('Métadonnées exportées et sauvegardées dans votre espace')
    } catch {
      toast.error('Export des métadonnées impossible.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Row title="Sauvegarder les métadonnées" description="Titres, progression, favoris, playlists et collections au format JSON (téléchargé et copié dans votre espace).">
      <Button variant="secondary" size="sm" disabled={busy} onClick={() => void run()}>
        <Cloud size={15} strokeWidth={1.5} /> Exporter
      </Button>
    </Row>
  )
}

export function CloudSettingsGroups() {
  return (
    <>
      <AccountGroup />
      <StorageGroup />
      <MigrationGroup />
    </>
  )
}
