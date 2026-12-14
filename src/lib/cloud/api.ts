/** Typed access to the Cloud Functions (callable functions, ID token sent automatically). */
import { FunctionsError, httpsCallable } from 'firebase/functions'
import type { FormatId } from '@/shared/formats'
import type { MediaKind } from '@/shared/kinds'
import { getFirebase } from './firebase'

async function call<Result>(name: string, data: unknown = {}): Promise<Result> {
  const { functions } = getFirebase()
  const result = await httpsCallable<unknown, Result>(functions, name, { timeout: 70_000 })(data)
  return result.data
}

export interface PrepareUploadInput {
  kind: MediaKind
  fileName: string
  size: number
  format: FormatId
  mime: string
  fingerprint: string | null
  title: string
  metadata: Record<string, unknown>
  allowDuplicate?: boolean
}

export type PrepareUploadResult =
  | { mediaId: string; storagePath: string; chunkSize: number; duplicateOf?: undefined }
  | { duplicateOf: string; title: string; mediaId?: undefined }

export type UrlPurpose = 'stream' | 'download' | 'subtitle'

export interface UrlRequest {
  id: string
  purpose: UrlPurpose
  trackId?: string
  variant?: 'original' | 'converted'
}

export interface SignedUrl {
  id: string
  purpose: UrlPurpose
  url?: string
  expiresAt?: number
  variant?: 'original' | 'converted'
  trackId?: string
  error?: string
}

export interface ConversionQuote {
  minutes: number
  costUsd: number
  renditions: Array<{ height: number; bitrateBps: number }>
  enabled: boolean
  remainingMinutes: number
  location: string
}

export const api = {
  activateAccess: () => call<{ granted: boolean }>('activateAccess'),
  prepareUpload: (input: PrepareUploadInput) => call<PrepareUploadResult>('prepareUpload', input),
  completeUpload: (mediaId: string, metadata: Record<string, unknown> = {}) =>
    call<{ status: 'ready'; thumbnailPath?: string | null }>('completeUpload', { mediaId, metadata }),
  abortUpload: (mediaId: string) => call<{ aborted: boolean }>('abortUpload', { mediaId }),
  getMediaUrls: (requests: UrlRequest[]) => call<{ urls: SignedUrl[] }>('getMediaUrls', { requests }),
  purgeMedia: (ids: string[]) => call<{ purged: number; freedBytes: number }>('purgeMedia', { ids }),
  purgeExpiredTrash: () => call<{ purged: number; freedBytes: number }>('purgeExpiredTrash'),
  cleanupStaleUploads: () => call<{ removed: number }>('cleanupStaleUploads'),
  estimateConversion: (mediaId: string, mode: 'mp4' | 'hls') => call<ConversionQuote>('estimateConversion', { mediaId, mode }),
  requestConversion: (mediaId: string, mode: 'mp4' | 'hls', acceptedCostUsd: number) =>
    call<{ status: string }>('requestConversion', { mediaId, mode, acceptedCostUsd }),
  getConversionStatus: (mediaId: string) => call<{ status: string }>('getConversionStatus', { mediaId }),
}

/** French message for a Cloud Functions error. */
export function describeApiError(error: unknown): string {
  if (error instanceof FunctionsError) {
    switch (error.code) {
      case 'functions/unauthenticated':
        return 'Votre session a expiré : reconnectez-vous.'
      case 'functions/permission-denied':
        return 'Accès refusé.'
      case 'functions/resource-exhausted':
        return error.message || 'Limite atteinte : réessayez plus tard.'
      case 'functions/unavailable':
      case 'functions/deadline-exceeded':
      case 'functions/internal':
        return 'Le service est momentanément indisponible. Vérifiez votre connexion et réessayez.'
      default:
        return error.message || 'Une erreur est survenue.'
    }
  }
  if (error instanceof Error && error.message) return error.message
  return 'Une erreur est survenue.'
}
