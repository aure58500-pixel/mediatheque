/**
 * End-to-end backend scenario on the Firebase emulators: access control,
 * prepared upload, chunked and resumed upload, server-side validation,
 * signed URLs with HTTP Range, duplicates, isolation, trash and purge.
 */
import { createHash } from 'node:crypto'
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app'
import { connectAuthEmulator, GoogleAuthProvider, initializeAuth, inMemoryPersistence, signInWithCredential, type Auth } from 'firebase/auth'
import { connectFirestoreEmulator, doc, getDoc, getFirestore, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore'
import { connectFunctionsEmulator, getFunctions, httpsCallable, type Functions } from 'firebase/functions'
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { getBytes, ref } from 'firebase/storage'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { resumableUpload, UploadError } from '@/lib/cloud/resumableUpload'
import { BUCKET, PROJECT_ID, rulesEnvironment } from '../helpers'

const STORAGE = `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST ?? '127.0.0.1:9199'}`

interface Client {
  app: FirebaseApp
  auth: Auth
  functions: Functions
  uid: string
  call: <T = Record<string, unknown>>(name: string, data?: unknown) => Promise<T>
  token: (force?: boolean) => Promise<string>
}

let env: RulesTestEnvironment
const clients: Client[] = []

async function signIn(name: string, email: string): Promise<Client> {
  const app = initializeApp({ apiKey: 'demo-key', projectId: PROJECT_ID, storageBucket: BUCKET }, name)
  const auth = initializeAuth(app, { persistence: inMemoryPersistence })
  connectAuthEmulator(auth, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099'}`, { disableWarnings: true })
  const functions = getFunctions(app, 'europe-west9')
  const [host, port] = (process.env.FUNCTIONS_EMULATOR_HOST ?? '127.0.0.1:5001').split(':')
  connectFunctionsEmulator(functions, host, Number(port))
  const credential = GoogleAuthProvider.credential(JSON.stringify({ sub: `${name}-google`, email, email_verified: true }))
  const { user } = await signInWithCredential(auth, credential)
  const client: Client = {
    app,
    auth,
    functions,
    uid: user.uid,
    call: async (fn, data) => (await httpsCallable(functions, fn)(data ?? {})).data as never,
    token: (force) => user.getIdToken(force),
  }
  clients.push(client)
  return client
}

/** A few bytes that every validator recognises as an MP4 file. */
function fakeMp4(size: number): Uint8Array {
  const bytes = new Uint8Array(size)
  for (let i = 0; i < size; i++) bytes[i] = (i * 31 + 7) % 251
  bytes.set([0, 0, 0, 0x18, ...new TextEncoder().encode('ftypisom'), 0, 0, 2, 0, ...new TextEncoder().encode('isomiso2')], 0)
  return bytes
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

async function upload(client: Client, path: string, bytes: Uint8Array, contentType: string, extra: Partial<Parameters<typeof resumableUpload>[0]> = {}) {
  return resumableUpload({
    endpoint: STORAGE,
    bucket: BUCKET,
    path,
    file: new Blob([bytes as BlobPart], { type: contentType }),
    contentType,
    getToken: client.token,
    chunkSize: 64 * 1024,
    ...extra,
  })
}

/** Reads an object of the functions' bucket, bypassing the security rules. */
async function readObject(path: string): Promise<Uint8Array> {
  let bytes = new Uint8Array()
  await env.withSecurityRulesDisabled(async (context) => {
    bytes = new Uint8Array(await getBytes(ref(context.storage(`gs://${BUCKET}`), path)))
  })
  return bytes
}

let alice: Client
let bob: Client

beforeAll(async () => {
  env = await rulesEnvironment()
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'config/access'), { emails: ['alice@example.com', 'bob@example.com'] })
  })
  alice = await signIn('alice', 'alice@example.com')
  bob = await signIn('bob', 'bob@example.com')
})

afterAll(async () => {
  await Promise.all(clients.map((client) => deleteApp(client.app)))
  await env.cleanup()
})

describe('access control', () => {
  it('refuses the library before the access is activated', async () => {
    await expect(alice.call('prepareUpload', { kind: 'movie' })).rejects.toMatchObject({ code: 'functions/permission-denied' })
  })

  it('keeps the library closed to emails outside the allow list', async () => {
    const mallory = await signIn('mallory', 'mallory@example.com')
    expect(await mallory.call('activateAccess')).toEqual({ granted: false })
    await mallory.token(true)
    await expect(mallory.call('getMediaUrls', { requests: [{ id: 'x', purpose: 'stream' }] })).rejects.toMatchObject({
      code: 'functions/permission-denied',
    })
  })

  it('grants the claim to allow-listed emails and creates the profile', async () => {
    expect(await alice.call('activateAccess')).toEqual({ granted: true })
    expect(await bob.call('activateAccess')).toEqual({ granted: true })
    const claims = (await alice.auth.currentUser!.getIdTokenResult(true)).claims
    await bob.token(true)
    expect(claims.portee).toBe(true)
    const db = getFirestore(alice.app)
    connectFirestoreEmulator(db, '127.0.0.1', Number((process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8085').split(':')[1]))
    const profile = await getDoc(doc(db, `users/${alice.uid}`))
    expect(profile.get('usage')).toEqual({ bytes: 0, files: 0 })
  })
})

describe('import, playback and deletion', () => {
  const size = 300 * 1024 + 123
  const bytes = fakeMp4(size)
  let mediaId = ''
  let storagePath = ''

  it('prepares an import with validated metadata', async () => {
    const result = await alice.call<{ mediaId: string; storagePath: string }>('prepareUpload', {
      kind: 'movie',
      fileName: 'Le Film (2010).mp4',
      size,
      format: 'mp4',
      mime: 'video/mp4',
      fingerprint: 'fp-film',
      title: 'Le Film',
      metadata: { year: 2010, duration: 5400, height: 1080, injected: 'dropped', genres: ['Drame'] },
    })
    mediaId = result.mediaId
    storagePath = result.storagePath
    expect(storagePath).toBe(`users/${alice.uid}/movies/${mediaId}/original.mp4`)
  })

  it('rejects a format that does not belong to the category', async () => {
    await expect(
      alice.call('prepareUpload', { kind: 'music', fileName: 'a.pdf', size: 10, format: 'pdf', mime: 'application/pdf' }),
    ).rejects.toMatchObject({ code: 'functions/invalid-argument' })
  })

  it('resumes an interrupted upload from the bytes already stored', async () => {
    const controller = new AbortController()
    let session: string | null = null
    let sent = 0
    await expect(
      upload(alice, storagePath, bytes, 'video/mp4', {
        signal: controller.signal,
        onSession: (url) => (session = url),
        onProgress: (uploaded) => {
          sent = uploaded
          if (uploaded >= 128 * 1024) controller.abort()
        },
      }),
    ).rejects.toBeInstanceOf(UploadError)
    expect(session).not.toBeNull()
    expect(sent).toBeGreaterThanOrEqual(128 * 1024)

    const progress: number[] = []
    const result = await upload(alice, storagePath, bytes, 'video/mp4', { sessionUrl: session, onProgress: (uploaded) => progress.push(uploaded) })
    expect(result.size).toBe(size)
    // Resumed past the start: the first chunk was not sent again.
    expect(progress[0]).toBeGreaterThanOrEqual(64 * 1024)
    expect(sha256(await readObject(storagePath))).toBe(sha256(bytes))
  })

  it('refuses an upload into another user’s library', async () => {
    await expect(upload(bob, storagePath, bytes, 'video/mp4')).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('validates the stored file and marks the media as ready', async () => {
    const webp = new Uint8Array([...new TextEncoder().encode('RIFF'), 0, 0, 0, 0, ...new TextEncoder().encode('WEBPVP8 '), ...new Uint8Array(64)])
    await upload(alice, `users/${alice.uid}/thumbnails/${mediaId}.webp`, webp, 'image/webp')
    const result = await alice.call<{ status: string; thumbnailPath: string }>('completeUpload', { mediaId, metadata: { width: 1920 } })
    expect(result).toEqual({ status: 'ready', thumbnailPath: `users/${alice.uid}/thumbnails/${mediaId}.webp` })

    await env.withSecurityRulesDisabled(async (context) => {
      const media = await getDoc(doc(context.firestore(), `users/${alice.uid}/media/${mediaId}`))
      expect(media.get('status')).toBe('ready')
      expect(media.get('year')).toBe(2010)
      expect(media.get('genres')).toEqual(['Drame'])
      expect(media.get('width')).toBe(1920)
      expect(media.get('injected')).toBeUndefined()
      const profile = await getDoc(doc(context.firestore(), `users/${alice.uid}`))
      expect(profile.get('usage')).toEqual({ bytes: size, files: 1 })
    })
  })

  it('detects duplicates by fingerprint', async () => {
    const result = await alice.call('prepareUpload', { kind: 'movie', fileName: 'copie.mp4', size, format: 'mp4', mime: 'video/mp4', fingerprint: 'fp-film' })
    expect(result).toEqual({ duplicateOf: mediaId, title: 'Le Film' })
  })

  it('serves the file through a URL that honours HTTP Range requests', async () => {
    // Optional fields arrive as null from the web SDK (undefined is encoded as null).
    const { urls } = await alice.call<{ urls: Array<{ url: string; expiresAt: number }> }>('getMediaUrls', {
      requests: [{ id: mediaId, purpose: 'stream', trackId: null, variant: null }],
    })
    expect(urls[0].expiresAt).toBeGreaterThan(Date.now())
    const response = await fetch(urls[0].url, { headers: { Range: 'bytes=1000-1999' } })
    expect(response.status).toBe(206)
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes.slice(1000, 2000))
  })

  it('never signs URLs for another user’s media', async () => {
    const { urls } = await bob.call<{ urls: Array<{ error?: string }> }>('getMediaUrls', { requests: [{ id: mediaId, purpose: 'stream' }] })
    expect(urls[0].error).toBe('not-found')
  })

  it('rejects a file whose content does not match its declared format', async () => {
    const pdf = new TextEncoder().encode('%PDF-1.7\n' + 'x'.repeat(5000))
    const prepared = await alice.call<{ mediaId: string; storagePath: string }>('prepareUpload', {
      kind: 'movie',
      fileName: 'faux.mp4',
      size: pdf.length,
      format: 'mp4',
      mime: 'video/mp4',
      fingerprint: 'fp-fake',
    })
    await upload(alice, prepared.storagePath, pdf, 'video/mp4')
    await expect(alice.call('completeUpload', { mediaId: prepared.mediaId })).rejects.toMatchObject({ code: 'functions/invalid-argument' })
    await env.withSecurityRulesDisabled(async (context) => {
      const media = await getDoc(doc(context.firestore(), `users/${alice.uid}/media/${prepared.mediaId}`))
      expect(media.get('status')).toBe('failed')
    })
    await expect(readObject(prepared.storagePath)).rejects.toThrow()
  })

  it('cancels an unfinished import', async () => {
    const prepared = await alice.call<{ mediaId: string }>('prepareUpload', {
      kind: 'video',
      fileName: 'vacances.mp4',
      size: 1000,
      format: 'mp4',
      mime: 'video/mp4',
      fingerprint: null,
    })
    expect(await alice.call('abortUpload', { mediaId: prepared.mediaId })).toEqual({ aborted: true })
  })

  it('moves to the trash, then purges files and updates the usage', async () => {
    const db = getFirestore(alice.app)
    await updateDoc(doc(db, `users/${alice.uid}/media/${mediaId}`), { deletedAt: Date.now(), updatedAt: Date.now(), syncedAt: serverTimestamp() })
    const result = await alice.call('purgeMedia', { ids: [mediaId] })
    expect(result).toEqual({ purged: 1, freedBytes: size })
    await expect(readObject(storagePath)).rejects.toThrow()
    await env.withSecurityRulesDisabled(async (context) => {
      const media = await getDoc(doc(context.firestore(), `users/${alice.uid}/media/${mediaId}`))
      expect(media.get('status')).toBe('purged')
      const profile = await getDoc(doc(context.firestore(), `users/${alice.uid}`))
      expect(profile.get('usage')).toEqual({ bytes: 0, files: 0 })
    })
  })

  it('enforces the storage quota', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'config/limits'), { maxUserBytes: 1000 })
    })
    await expect(
      alice.call('prepareUpload', { kind: 'movie', fileName: 'gros.mp4', size: 5000, format: 'mp4', mime: 'video/mp4', fingerprint: null }),
    ).rejects.toMatchObject({ code: 'functions/resource-exhausted' })
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'config/limits'), {})
    })
  })

  it('keeps conversions off until they are explicitly enabled', async () => {
    const prepared = await alice.call<{ mediaId: string; storagePath: string }>('prepareUpload', {
      kind: 'movie',
      fileName: 'film.mkv',
      size,
      format: 'mp4',
      mime: 'video/mp4',
      fingerprint: 'fp-conv',
      metadata: { duration: 7200, height: 1080 },
    })
    await upload(alice, prepared.storagePath, bytes, 'video/mp4')
    await alice.call('completeUpload', { mediaId: prepared.mediaId })
    const quote = await alice.call<{ enabled: boolean; minutes: number; costUsd: number }>('estimateConversion', { mediaId: prepared.mediaId })
    expect(quote).toMatchObject({ enabled: false, minutes: 120, costUsd: 3.6 })
    await expect(
      alice.call('requestConversion', { mediaId: prepared.mediaId, acceptedCostUsd: 100 }),
    ).rejects.toMatchObject({ code: 'functions/failed-precondition' })
  })
})
