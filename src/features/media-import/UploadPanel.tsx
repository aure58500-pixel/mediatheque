import { Check, ChevronDown, CloudUpload, CopyCheck, Pause, Play, RotateCcw, X } from 'lucide-react'
import { AnimatePresence, m } from 'motion/react'
import { useEffect, useMemo, useState } from 'react'
import { Button, IconButton } from '@/components/ui/Button'
import { ProgressBar } from '@/components/ui/Feedback'
import { cn } from '@/lib/cn'
import { api } from '@/lib/cloud/api'
import { useCloud, useLibrary, useUploads } from '@/lib/cloud/context'
import type { UploadJob } from '@/lib/cloud/uploads'
import { formatBytes, formatDuration, formatTransferRate } from '@/lib/format'
import { useNow } from '@/lib/hooks'
import { KINDS } from '@/lib/media/kinds'
import type { MediaKind } from '@/shared/kinds'

const PHASES: Record<UploadJob['phase'], string> = {
  queued: 'En attente',
  preparing: 'Préparation',
  uploading: 'Envoi',
  finalizing: 'Vérification',
  done: 'Importé',
  duplicate: 'Déjà présent',
  paused: 'En pause',
  error: 'Erreur',
  cancelled: 'Annulé',
}

const ACTIVE: UploadJob['phase'][] = ['queued', 'preparing', 'uploading', 'finalizing']

function JobRow({ job }: { job: UploadJob }) {
  const { uploads } = useCloud()
  const Icon = KINDS[job.kind].icon
  const fraction = job.total ? job.sent / job.total : 0
  const remaining = job.speed > 0 ? (job.total - job.sent) / job.speed : null

  return (
    <li className="py-2.5">
      <div className="flex items-center gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-subtle text-fg-2">
          {job.phase === 'done' ? <Check size={16} strokeWidth={2} /> : <Icon size={16} strokeWidth={1.5} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-fg">{job.title}</p>
          <p className="truncate text-xs text-fg-3 tabular">
            {PHASES[job.phase]}
            {job.phase === 'uploading' && ` ${Math.floor(fraction * 100)} %`}
            {job.phase === 'uploading' && ` · ${formatBytes(job.sent)} sur ${formatBytes(job.total)}`}
            {job.phase === 'uploading' && job.speed > 0 && ` · ${formatTransferRate(job.speed)}`}
            {job.phase === 'uploading' && remaining !== null && remaining > 3 && ` · ${formatDuration(remaining)} restantes`}
            {job.resumed && job.phase === 'uploading' && ' · reprise'}
            {job.phase === 'error' && job.error && ` · ${job.error}`}
            {job.phase === 'duplicate' && job.duplicateOf && ` · « ${job.duplicateOf.title} »`}
          </p>
        </div>
        <div className="flex shrink-0 items-center">
          {(job.phase === 'uploading' || job.phase === 'queued' || job.phase === 'preparing') && (
            <IconButton label="Mettre en pause" size="sm" onClick={() => uploads.pause(job.id)} icon={<Pause size={15} strokeWidth={1.75} />} />
          )}
          {job.phase === 'paused' && (
            <IconButton label="Reprendre" size="sm" onClick={() => uploads.resume(job.id)} icon={<Play size={15} strokeWidth={1.75} />} />
          )}
          {job.phase === 'error' && (
            <IconButton label="Réessayer" size="sm" onClick={() => uploads.resume(job.id)} icon={<RotateCcw size={15} strokeWidth={1.75} />} />
          )}
          {job.phase === 'duplicate' && (
            <IconButton
              label="Importer quand même"
              size="sm"
              onClick={() => uploads.importAnyway(job.id)}
              icon={<CopyCheck size={15} strokeWidth={1.75} />}
            />
          )}
          {!['done', 'cancelled', 'duplicate'].includes(job.phase) && (
            <IconButton label="Annuler l’envoi" size="sm" onClick={() => void uploads.cancel(job.id)} icon={<X size={15} strokeWidth={1.75} />} />
          )}
        </div>
      </div>
      {ACTIVE.includes(job.phase) && <ProgressBar value={job.phase === 'finalizing' ? 1 : fraction} label={`Envoi de ${job.title}`} className="mt-2" />}
    </li>
  )
}

/**
 * Floating upload panel: progress, speed, remaining time, pause / resume /
 * cancel, and imports interrupted during a previous visit.
 */
export function UploadPanel({ onResume }: { onResume: (kind: MediaKind) => void }) {
  const jobs = useUploads()
  const { uploads } = useCloud()
  const { media } = useLibrary()
  const [collapsed, setCollapsed] = useState(false)
  const now = useNow(30_000)

  const activeIds = useMemo(() => new Set(jobs.map((job) => job.mediaId).filter(Boolean)), [jobs])
  const interrupted = useMemo(
    () => media.filter((item) => item.status === 'uploading' && !activeIds.has(item.id) && now - item.createdAt > 60_000),
    [media, activeIds, now],
  )
  const active = jobs.filter((job) => ACTIVE.includes(job.phase))
  const sent = jobs.reduce((sum, job) => sum + (ACTIVE.includes(job.phase) ? job.sent : 0), 0)
  const total = jobs.reduce((sum, job) => sum + (ACTIVE.includes(job.phase) ? job.total : 0), 0)
  const visible = jobs.length > 0 || interrupted.length > 0

  // Leaving the page during an upload: the browser asks for confirmation.
  useEffect(() => {
    if (active.length === 0) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [active.length])

  return (
    <AnimatePresence>
      {visible && (
        <m.section
          aria-label="Imports"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          className="glass-strong fixed right-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] left-3 z-40 rounded-2xl shadow-float ring-1 ring-line sm:left-auto sm:w-[380px] md:right-5 md:bottom-5"
        >
          <header className="flex items-center gap-3 px-4 py-3">
            <CloudUpload size={18} strokeWidth={1.5} className="shrink-0 text-fg-2" />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-fg">
                {active.length > 0
                  ? `Envoi de ${active.length} fichier${active.length > 1 ? 's' : ''} · ${total ? Math.floor((sent / total) * 100) : 0} %`
                  : interrupted.length > 0 && jobs.length === 0
                    ? `${interrupted.length} import${interrupted.length > 1 ? 's' : ''} interrompu${interrupted.length > 1 ? 's' : ''}`
                    : 'Imports terminés'}
              </p>
            </div>
            <IconButton
              label={collapsed ? 'Afficher les imports' : 'Réduire'}
              size="sm"
              onClick={() => setCollapsed((value) => !value)}
              icon={<ChevronDown size={16} strokeWidth={1.75} className={cn('transition-transform', collapsed && 'rotate-180')} />}
            />
            {active.length === 0 && jobs.length > 0 && (
              <IconButton label="Fermer" size="sm" onClick={() => uploads.clearFinished()} icon={<X size={16} strokeWidth={1.75} />} />
            )}
          </header>
          {!collapsed && (
            <div className="max-h-[min(50dvh,360px)] overflow-y-auto border-t border-line px-4">
              {interrupted.length > 0 && (
                <div className="border-b border-line py-3">
                  <p className="text-xs text-fg-2">
                    Ces imports ont été interrompus. Choisissez à nouveau le même fichier : l’envoi reprend là où il s’était arrêté.
                  </p>
                  <ul className="mt-2 space-y-2">
                    {interrupted.map((item) => (
                      <li key={item.id} className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-[13px] text-fg">{item.file.name}</span>
                        <Button size="sm" variant="secondary" onClick={() => onResume(item.kind)}>
                          Reprendre
                        </Button>
                        <IconButton label="Abandonner cet import" size="sm" onClick={() => void api.abortUpload(item.id)} icon={<X size={15} strokeWidth={1.75} />} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <ul className="divide-y divide-line">
                {jobs.map((job) => (
                  <JobRow key={job.id} job={job} />
                ))}
              </ul>
            </div>
          )}
        </m.section>
      )}
    </AnimatePresence>
  )
}
