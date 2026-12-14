import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { doc, setDoc } from 'firebase/firestore'
import { deleteObject, getBytes, ref, uploadBytes } from 'firebase/storage'
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'
import { allowed, rulesEnvironment } from '../helpers'

let env: RulesTestEnvironment

const PATH = 'users/alice/movies/m1/original.mp4'
const bytes = (size: number) => new Uint8Array(size).fill(7)

beforeAll(async () => {
  env = await rulesEnvironment()
})

afterAll(async () => {
  await env.cleanup()
})

beforeEach(async () => {
  await env.clearFirestore()
  await env.clearStorage()
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore()
    const file = { name: 'film.mp4', type: 'video/mp4', size: 2048, format: 'mp4', fingerprint: null, md5: null }
    await setDoc(doc(db, 'users/alice/media/m1'), { kind: 'movie', status: 'uploading', storagePath: PATH, file })
    await setDoc(doc(db, 'users/alice/media/done'), { kind: 'movie', status: 'ready', storagePath: 'users/alice/movies/done/original.mp4', file })
    await uploadBytes(ref(context.storage(), 'users/bob/movies/b1/original.mp4'), bytes(16), { contentType: 'video/mp4' })
    await uploadBytes(ref(context.storage(), 'users/alice/movies/done/original.mp4'), bytes(2048), { contentType: 'video/mp4' })
  })
})

const aliceStorage = () => env.authenticatedContext('alice', allowed('alice@example.com')).storage()

describe('original files', () => {
  it('accepts the upload prepared by the server, with the declared size and type', async () => {
    await assertSucceeds(uploadBytes(ref(aliceStorage(), PATH), bytes(2048), { contentType: 'video/mp4' }))
  })

  it('refuses a different size or type than declared', async () => {
    await assertFails(uploadBytes(ref(aliceStorage(), PATH), bytes(4096), { contentType: 'video/mp4' }))
    await assertFails(uploadBytes(ref(aliceStorage(), PATH), bytes(2048), { contentType: 'text/html' }))
  })

  it('refuses unprepared paths, other folders and finished imports', async () => {
    await assertFails(uploadBytes(ref(aliceStorage(), 'users/alice/movies/unknown/original.mp4'), bytes(2048), { contentType: 'video/mp4' }))
    await assertFails(uploadBytes(ref(aliceStorage(), 'users/alice/music/m1/original.mp4'), bytes(2048), { contentType: 'video/mp4' }))
    await assertFails(uploadBytes(ref(aliceStorage(), 'users/alice/movies/done/original.mp4'), bytes(2048), { contentType: 'video/mp4' }))
    await assertFails(uploadBytes(ref(aliceStorage(), 'users/alice/movies/m1/evil.html'), bytes(2048), { contentType: 'video/mp4' }))
  })

  it('refuses uploads without the access claim or into another library', async () => {
    const noClaim = env.authenticatedContext('alice', { email: 'alice@example.com', email_verified: true }).storage()
    await assertFails(uploadBytes(ref(noClaim, PATH), bytes(2048), { contentType: 'video/mp4' }))
    const bob = env.authenticatedContext('bob', allowed('bob@example.com')).storage()
    await assertFails(uploadBytes(ref(bob, PATH), bytes(2048), { contentType: 'video/mp4' }))
  })

  it('isolates reads and forbids client deletions', async () => {
    await assertSucceeds(getBytes(ref(aliceStorage(), 'users/alice/movies/done/original.mp4')))
    await assertFails(getBytes(ref(aliceStorage(), 'users/bob/movies/b1/original.mp4')))
    await assertFails(getBytes(ref(env.unauthenticatedContext().storage(), 'users/alice/movies/done/original.mp4')))
    await assertFails(deleteObject(ref(aliceStorage(), 'users/alice/movies/done/original.mp4')))
  })
})

describe('companion files', () => {
  it('accepts small images as thumbnails and nothing else', async () => {
    await assertSucceeds(uploadBytes(ref(aliceStorage(), 'users/alice/thumbnails/m1.webp'), bytes(1000), { contentType: 'image/webp' }))
    await assertFails(uploadBytes(ref(aliceStorage(), 'users/alice/thumbnails/m1.webp'), bytes(1000), { contentType: 'text/html' }))
    await assertFails(uploadBytes(ref(aliceStorage(), 'users/alice/thumbnails/m1.webp'), bytes(1024 * 1024 + 1), { contentType: 'image/webp' }))
    await assertFails(uploadBytes(ref(aliceStorage(), 'users/alice/thumbnails/m1.svg'), bytes(100), { contentType: 'image/webp' }))
  })

  it('accepts WebVTT subtitles for an existing media only', async () => {
    await assertSucceeds(uploadBytes(ref(aliceStorage(), 'users/alice/subtitles/m1/fr.vtt'), bytes(100), { contentType: 'text/vtt' }))
    await assertFails(uploadBytes(ref(aliceStorage(), 'users/alice/subtitles/nope/fr.vtt'), bytes(100), { contentType: 'text/vtt' }))
    await assertFails(uploadBytes(ref(aliceStorage(), 'users/alice/subtitles/m1/fr.vtt'), bytes(100), { contentType: 'text/plain' }))
  })

  it('accepts JSON metadata backups', async () => {
    await assertSucceeds(uploadBytes(ref(aliceStorage(), 'users/alice/metadata/backup-2026-12-14.json'), bytes(100), { contentType: 'application/json' }))
    await assertFails(uploadBytes(ref(aliceStorage(), 'users/alice/metadata/backup.exe'), bytes(100), { contentType: 'application/json' }))
  })

  it('denies everything outside users/{uid}', async () => {
    await assertFails(uploadBytes(ref(aliceStorage(), 'public/index.html'), bytes(10), { contentType: 'text/html' }))
    await assertFails(getBytes(ref(aliceStorage(), 'public/index.html')))
  })
})
