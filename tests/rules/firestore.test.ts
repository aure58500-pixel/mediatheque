import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { deleteDoc, doc, getDoc, getDocs, collection, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'
import { allowed, rulesEnvironment } from '../helpers'

let env: RulesTestEnvironment

const media = (overrides: Record<string, unknown> = {}) => ({
  kind: 'movie',
  title: 'Film',
  status: 'ready',
  file: { name: 'film.mp4', type: 'video/mp4', size: 1000, format: 'mp4', fingerprint: 'abc', md5: null },
  storagePath: 'users/alice/movies/m1/original.mp4',
  thumbnailPath: null,
  collectionIds: [],
  favoritedAt: null,
  deletedAt: null,
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
})

beforeAll(async () => {
  env = await rulesEnvironment()
})

afterAll(async () => {
  await env.cleanup()
})

beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore()
    await setDoc(doc(db, 'users/alice'), { email: 'alice@example.com', settings: {}, usage: { bytes: 1000, files: 1 } })
    await setDoc(doc(db, 'users/alice/media/m1'), media())
    await setDoc(doc(db, 'users/bob/media/b1'), media({ storagePath: 'users/bob/movies/b1/original.mp4' }))
    await setDoc(doc(db, 'users/alice/media/gone'), { kind: 'movie', status: 'purged', deletedAt: 1, purgedAt: 1 })
    await setDoc(doc(db, 'config/access'), { emails: ['alice@example.com'] })
  })
})

const alice = () => env.authenticatedContext('alice', allowed('alice@example.com')).firestore()

describe('isolation and access claim', () => {
  it('refuses anonymous visitors', async () => {
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'users/alice/media/m1')))
  })

  it('refuses a signed-in account without the access claim', async () => {
    const db = env.authenticatedContext('alice', { email: 'alice@example.com', email_verified: true }).firestore()
    await assertFails(getDoc(doc(db, 'users/alice/media/m1')))
  })

  it('refuses an unverified email even with the claim', async () => {
    const db = env.authenticatedContext('alice', { email: 'alice@example.com', email_verified: false, portee: true }).firestore()
    await assertFails(getDoc(doc(db, 'users/alice/media/m1')))
  })

  it('lets the owner read their own media and profile', async () => {
    await assertSucceeds(getDoc(doc(alice(), 'users/alice/media/m1')))
    await assertSucceeds(getDocs(collection(alice(), 'users/alice/media')))
    await assertSucceeds(getDoc(doc(alice(), 'users/alice')))
  })

  it('never exposes another user’s library', async () => {
    await assertFails(getDoc(doc(alice(), 'users/bob/media/b1')))
    await assertFails(getDocs(collection(alice(), 'users/bob/media')))
    await assertFails(updateDoc(doc(alice(), 'users/bob/media/b1'), { title: 'x', updatedAt: 2, syncedAt: serverTimestamp() }))
  })

  it('hides the allow list and server configuration', async () => {
    await assertFails(getDoc(doc(alice(), 'config/access')))
    await assertFails(setDoc(doc(alice(), 'config/access'), { emails: ['mallory@example.com'] }))
  })
})

describe('media documents', () => {
  it('can only be created and deleted by the server', async () => {
    await assertFails(setDoc(doc(alice(), 'users/alice/media/new'), { ...media(), syncedAt: serverTimestamp() }))
    await assertFails(deleteDoc(doc(alice(), 'users/alice/media/m1')))
  })

  it('accepts edits of descriptive fields, favourites, progress and trash', async () => {
    await assertSucceeds(
      updateDoc(doc(alice(), 'users/alice/media/m1'), {
        title: 'Nouveau titre',
        favoritedAt: Date.now(),
        progress: { position: 120, duration: 5400, updatedAt: Date.now() },
        deletedAt: Date.now(),
        updatedAt: Date.now(),
        syncedAt: serverTimestamp(),
      }),
    )
  })

  it('requires the server sync timestamp', async () => {
    await assertFails(updateDoc(doc(alice(), 'users/alice/media/m1'), { title: 'x', updatedAt: 2 }))
    await assertFails(updateDoc(doc(alice(), 'users/alice/media/m1'), { title: 'x', updatedAt: 2, syncedAt: new Date(0) }))
  })

  it('protects the file, the storage path, the status and the kind', async () => {
    const stamp = { updatedAt: 2, syncedAt: serverTimestamp() }
    await assertFails(updateDoc(doc(alice(), 'users/alice/media/m1'), { 'file.size': 1, ...stamp }))
    await assertFails(updateDoc(doc(alice(), 'users/alice/media/m1'), { storagePath: 'users/bob/movies/b1/original.mp4', ...stamp }))
    await assertFails(updateDoc(doc(alice(), 'users/alice/media/m1'), { status: 'ready', thumbnailPath: 'x', ...stamp }))
    await assertFails(updateDoc(doc(alice(), 'users/alice/media/m1'), { kind: 'music', ...stamp }))
    await assertFails(updateDoc(doc(alice(), 'users/alice/media/m1'), { conversion: { status: 'ready' }, ...stamp }))
  })

  it('validates types and sizes', async () => {
    const stamp = { updatedAt: 2, syncedAt: serverTimestamp() }
    await assertFails(updateDoc(doc(alice(), 'users/alice/media/m1'), { title: '', ...stamp }))
    await assertFails(updateDoc(doc(alice(), 'users/alice/media/m1'), { title: 'x'.repeat(301), ...stamp }))
    await assertFails(updateDoc(doc(alice(), 'users/alice/media/m1'), { favoritedAt: 'yes', ...stamp }))
    await assertFails(updateDoc(doc(alice(), 'users/alice/media/m1'), { genres: Array.from({ length: 21 }, (_, i) => `g${i}`), ...stamp }))
  })

  it('keeps purged tombstones immutable', async () => {
    await assertFails(updateDoc(doc(alice(), 'users/alice/media/gone'), { title: 'x', updatedAt: 2, syncedAt: serverTimestamp() }))
  })
})

describe('profile, collections, playlists and series', () => {
  it('lets the owner change synced settings only', async () => {
    await assertSucceeds(updateDoc(doc(alice(), 'users/alice'), { settings: { theme: 'dark' }, syncedAt: serverTimestamp() }))
    await assertFails(updateDoc(doc(alice(), 'users/alice'), { 'usage.bytes': 0, syncedAt: serverTimestamp() }))
    await assertFails(updateDoc(doc(alice(), 'users/alice'), { email: 'other@example.com', syncedAt: serverTimestamp() }))
  })

  it('validates collections', async () => {
    const valid = { name: 'Répertoire', createdAt: 1, updatedAt: 1, deletedAt: null, syncedAt: serverTimestamp() }
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/collections/c1'), valid))
    await assertFails(setDoc(doc(alice(), 'users/alice/collections/c2'), { ...valid, name: '' }))
    await assertFails(setDoc(doc(alice(), 'users/alice/collections/c3'), { ...valid, owner: 'bob' }))
    await assertFails(deleteDoc(doc(alice(), 'users/alice/collections/c1')))
  })

  it('validates playlists', async () => {
    const valid = { name: 'Soirée', itemIds: ['m1'], createdAt: 1, updatedAt: 1, deletedAt: null, syncedAt: serverTimestamp() }
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/playlists/p1'), valid))
    await assertFails(setDoc(doc(alice(), 'users/alice/playlists/p2'), { ...valid, itemIds: 'm1' }))
    await assertFails(setDoc(doc(env.authenticatedContext('bob', allowed('bob@example.com')).firestore(), 'users/alice/playlists/p3'), valid))
  })

  it('only accepts a series poster stored in the owner’s thumbnails', async () => {
    const valid = { title: 'Série', year: 2020, genres: [], createdAt: 1, updatedAt: 1, deletedAt: null, syncedAt: serverTimestamp() }
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/series/s1'), { ...valid, posterPath: 'users/alice/thumbnails/series-s1.webp' }))
    await assertFails(setDoc(doc(alice(), 'users/alice/series/s2'), { ...valid, posterPath: 'users/bob/thumbnails/series-s2.webp' }))
  })

  it('keeps server counters read-only', async () => {
    await assertSucceeds(getDoc(doc(alice(), 'users/alice/private/quota')))
    await assertFails(setDoc(doc(alice(), 'users/alice/private/quota'), { conversionMinutes: {} }))
  })
})
