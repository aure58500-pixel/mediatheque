/**
 * Shared backend plumbing: Admin SDK, access checks, rate limiting, logging.
 *
 * Security model (see docs/ARCHITECTURE-GCP.md):
 *  - every callable requires a Firebase ID token whose email is verified and
 *    which carries the `portee: true` custom claim, granted by `activateAccess`
 *    only to the emails listed in Firestore `config/access`;
 *  - a user only ever reaches `users/{uid}/…` (Firestore and Cloud Storage);
 *  - no service account key exists anywhere: signed URLs are signed through the
 *    IAM Credentials API with the function's own identity.
 */
import { createHash } from 'node:crypto'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore'
import { getStorage } from 'firebase-admin/storage'
import { logger, setGlobalOptions } from 'firebase-functions'
import { HttpsError, type CallableRequest } from 'firebase-functions/https'

// Deployed functions run as a dedicated service account holding only the roles
// they need (created by infra/setup-gcp.sh), not as the broad default compute
// account. FUNCTIONS_SERVICE_ACCOUNT overrides the name; the emulator ignores it.
const project = process.env.GCLOUD_PROJECT ?? ''
const deployed = process.env.FUNCTIONS_EMULATOR !== 'true' && project !== '' && !project.startsWith('demo-')
const serviceAccount = process.env.FUNCTIONS_SERVICE_ACCOUNT || (deployed ? `portee-functions@${project}.iam.gserviceaccount.com` : '')

// Here rather than in index.ts: ES modules evaluate their imports first, and
// every function module imports this file before declaring its functions.
setGlobalOptions({
  region: 'europe-west9',
  memory: '256MiB',
  timeoutSeconds: 60,
  // Hard ceiling on parallel instances: caps the cost of any runaway client.
  maxInstances: 3,
  concurrency: 40,
  ...(serviceAccount ? { serviceAccount } : {}),
})

initializeApp()

export const db = getFirestore()
export const auth = getAuth()
export const storage = getStorage()
export const bucket = () => storage.bucket()
export { FieldValue, Timestamp }

export const isEmulator = process.env.FUNCTIONS_EMULATOR === 'true'

export const ACCESS_CLAIM = 'portee'

export interface Caller {
  uid: string
  email: string
}

/** Pseudonymous identifier for logs (never log emails, tokens or URLs). */
export const logId = (uid: string) => createHash('sha256').update(uid).digest('hex').slice(0, 12)

export function log(event: string, uid: string | null, details: Record<string, unknown> = {}) {
  logger.info(event, { event, user: uid ? logId(uid) : null, ...details })
}

export function warn(event: string, uid: string | null, details: Record<string, unknown> = {}) {
  logger.warn(event, { event, user: uid ? logId(uid) : null, ...details })
}

/** Signed-in user with a verified email (used before the access claim exists). */
export function requireSignedIn(request: CallableRequest): Caller {
  const token = request.auth?.token
  if (!request.auth || !token) throw new HttpsError('unauthenticated', 'Connexion requise.')
  if (!token.email || token.email_verified !== true) {
    throw new HttpsError('permission-denied', 'Adresse e-mail non vérifiée.')
  }
  return { uid: request.auth.uid, email: token.email.toLowerCase() }
}

/** Signed-in user allowed to use the library. */
export function requireAccess(request: CallableRequest): Caller {
  const caller = requireSignedIn(request)
  if (request.auth?.token[ACCESS_CLAIM] !== true) {
    throw new HttpsError('permission-denied', 'Accès non autorisé.')
  }
  return caller
}

// ── Rate limiting ─────────────────────────────────────────────────────────
// Best effort, per instance (each function runs at most a few instances):
// it stops runaway loops and scripted abuse without any database cost.

const windows = new Map<string, number[]>()

export function rateLimit(uid: string, action: string, maxPerMinute: number) {
  const key = `${action}:${uid}`
  const now = Date.now()
  const recent = (windows.get(key) ?? []).filter((time) => now - time < 60_000)
  if (recent.length >= maxPerMinute) {
    warn('rate-limited', uid, { action })
    throw new HttpsError('resource-exhausted', 'Trop de requêtes : réessayez dans une minute.')
  }
  recent.push(now)
  windows.set(key, recent)
  if (windows.size > 5000) windows.clear()
}

// ── Input validation ──────────────────────────────────────────────────────

export function invalid(message: string): never {
  throw new HttpsError('invalid-argument', message)
}

export function asRecord(value: unknown, name = 'requête'): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(`${name} invalide.`)
  return value as Record<string, unknown>
}

/** Replaces control characters (keeps line breaks and tabs when asked). */
export function stripControlCharacters(value: string, keepLineBreaks = false): string {
  let out = ''
  for (const char of value) {
    const code = char.charCodeAt(0)
    const control = code < 32 || code === 127
    if (!control) out += char
    else if (keepLineBreaks && (code === 9 || code === 10 || code === 13)) out += char
    else out += ' '
  }
  return out
}

export function asString(value: unknown, name: string, max: number, { allowEmpty = false } = {}): string {
  if (typeof value !== 'string') invalid(`${name} invalide.`)
  const clean = stripControlCharacters(value).trim()
  if (!allowEmpty && !clean) invalid(`${name} vide.`)
  if (clean.length > max) invalid(`${name} trop long.`)
  return clean
}

export function asId(value: unknown, name = 'identifiant'): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(value)) invalid(`${name} invalide.`)
  return value
}

export function asIds(value: unknown, max: number): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > max) invalid('Liste d’identifiants invalide.')
  return [...new Set(value.map((id) => asId(id)))]
}

export function asInt(value: unknown, name: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) invalid(`${name} invalide.`)
  return value
}

export const userRef = (uid: string) => db.collection('users').doc(uid)
export const mediaRef = (uid: string, mediaId: string) => userRef(uid).collection('media').doc(mediaId)
export const quotaRef = (uid: string) => userRef(uid).collection('private').doc('quota')

export async function readLimits(): Promise<{ maxUserBytes: number; conversions: { enabled: boolean; maxMinutesPerMonth: number } }> {
  const snapshot = await db.collection('config').doc('limits').get()
  const data = snapshot.data() ?? {}
  const conversions = (data.conversions ?? {}) as Record<string, unknown>
  return {
    maxUserBytes: typeof data.maxUserBytes === 'number' ? data.maxUserBytes : 10 * 1024 ** 4,
    conversions: {
      enabled: conversions.enabled === true,
      maxMinutesPerMonth: typeof conversions.maxMinutesPerMonth === 'number' ? conversions.maxMinutesPerMonth : 0,
    },
  }
}
