/**
 * Per-user cloud session: repository (Firestore mirror), upload queue and the
 * score storage adapter, created once the user is signed in with access.
 */
import { useQueryClient } from '@tanstack/react-query'
import type { User } from 'firebase/auth'
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { queryKeys } from '@/lib/data/queryClient'
import { getSettings, replaceSettings, subscribeSettings } from '@/lib/settings/store'
import { StorageProvider } from '@/lib/storage/StorageProvider'
import type { Score } from '@/lib/storage/types'
import { api } from './api'
import { CloudScoreStorage, isLiveScore, mediaToScore } from './CloudScoreStorage'
import { CloudSessionContext, useCloud, useLibrary } from './context'
import { MediaRepository } from './repository'
import { UploadService } from './uploads'

/** Keeps the score pages' query cache in step with the realtime library. */
function ScoreCacheBridge() {
  const { repo } = useCloud()
  const queryClient = useQueryClient()
  const previous = useRef<readonly unknown[]>([])
  const previousCollections = useRef<unknown>(null)

  useEffect(
    () =>
      repo.subscribe(() => {
        const snapshot = repo.getSnapshot()
        if (snapshot.status !== 'ready') return
        const scores = snapshot.media.filter(isLiveScore)
        const changed = scores.length !== previous.current.length || scores.some((item, index) => item !== previous.current[index])
        if (changed) {
          previous.current = scores
          queryClient.setQueryData<Score[]>(queryKeys.scores, scores.map(mediaToScore))
        }
        if (snapshot.collections !== previousCollections.current) {
          previousCollections.current = snapshot.collections
          void queryClient.invalidateQueries({ queryKey: queryKeys.collections })
        }
      }),
    [repo, queryClient],
  )
  return null
}

const SETTINGS_STAMP = 'portee:settings-updated'

/** Preferences follow the user from one device to another (one small write per change). */
function SettingsSync() {
  const { repo } = useCloud()
  const { profile } = useLibrary()
  const applying = useRef(false)
  const remote = profile?.settings as { values?: unknown; updatedAt?: number } | undefined

  useEffect(() => {
    if (!remote?.values || !remote.updatedAt) return
    const local = Number(localStorage.getItem(SETTINGS_STAMP)) || 0
    if (remote.updatedAt <= local) return
    applying.current = true
    replaceSettings(remote.values)
    localStorage.setItem(SETTINGS_STAMP, String(remote.updatedAt))
    applying.current = false
  }, [remote?.updatedAt, remote?.values])

  useEffect(() => {
    let timer = 0
    const unsubscribe = subscribeSettings(() => {
      if (applying.current) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        const updatedAt = Date.now()
        localStorage.setItem(SETTINGS_STAMP, String(updatedAt))
        void repo.saveSettings({ values: getSettings(), updatedAt }).catch(() => undefined)
      }, 1500)
    })
    return () => {
      window.clearTimeout(timer)
      unsubscribe()
    }
  }, [repo])
  return null
}

const MAINTENANCE_KEY = 'portee:maintenance'

/** Daily housekeeping: empty expired trash entries and abandoned imports (server side). */
function useDailyMaintenance(uid: string) {
  useEffect(() => {
    const key = `${MAINTENANCE_KEY}:${uid}`
    const last = Number(localStorage.getItem(key)) || 0
    if (Date.now() - last < 86_400_000) return
    const timer = window.setTimeout(() => {
      localStorage.setItem(key, String(Date.now()))
      void api.purgeExpiredTrash().catch(() => undefined)
      void api.cleanupStaleUploads().catch(() => undefined)
    }, 15_000)
    return () => window.clearTimeout(timer)
  }, [uid])
}

export function CloudSessionProvider({ user, children }: { user: User; children: ReactNode }) {
  const repo = useMemo(() => new MediaRepository(user.uid), [user.uid])
  const uploads = useMemo(() => new UploadService(repo), [repo])
  const storage = useMemo(() => new CloudScoreStorage(repo, uploads), [repo, uploads])
  const value = useMemo(() => ({ user, repo, uploads }), [user, repo, uploads])

  useEffect(() => {
    void repo.start()
    return () => repo.stop()
  }, [repo])
  useDailyMaintenance(user.uid)

  return (
    <CloudSessionContext value={value}>
      <StorageProvider storage={storage}>
        <ScoreCacheBridge />
        <SettingsSync />
        {children}
      </StorageProvider>
    </CloudSessionContext>
  )
}
