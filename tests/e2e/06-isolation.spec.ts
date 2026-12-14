/**
 * Isolation between users: another allowed account sees an empty library and
 * cannot read, sign, list or overwrite anything of the owner's, whatever it
 * tries from its browser (interface, Firestore, Cloud Storage, functions).
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { BUCKET, FIRESTORE, STORAGE, USERS, currentUser, ensureImported, fileSha256, findMedia, fixture, newApp, shot, signIn, storedObjectSha256 } from './helpers'

test.describe.configure({ mode: 'serial' })

let owner: { context: BrowserContext; page: Page }
let friend: { context: BrowserContext; page: Page }
let ownerUid: string
let film: Awaited<ReturnType<typeof findMedia>>

test.beforeAll(async ({ browser }) => {
  owner = await newApp(browser)
  await signIn(owner.page, USERS.owner)
  ;({ uid: ownerUid } = await currentUser(owner.page))
  await ensureImported(owner.page, ownerUid, 'Le Voyage', '/films', ['Le Voyage (2024).mp4'])
  film = await findMedia(ownerUid, 'Le Voyage')
  friend = await newApp(browser)
  await signIn(friend.page, USERS.friend)
})
test.afterAll(async () => {
  await owner.context.close()
  await friend.context.close()
})

test('un autre compte autorisé a sa propre médiathèque, vide', async () => {
  const page = friend.page
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Alex')
  await expect(page.getByRole('heading', { name: 'Votre médiathèque est prête' })).toBeVisible()
  await page.goto(`/films/${film.id}`)
  await expect(page.getByText('Film introuvable')).toBeVisible()
  await page.goto(`/lecture/${film.id}`)
  await expect(page.getByText('Cette vidéo n’existe pas ou a été supprimée.')).toBeVisible()
  await shot(page, '50-isolation-autre-compte')
})

test('les données du propriétaire restent inaccessibles, même en appelant directement Google Cloud', async () => {
  const { token } = await currentUser(friend.page)
  const attempts = await friend.page.evaluate(
    async ({ token, ownerUid, film, STORAGE, FIRESTORE, BUCKET }) => {
      const firebase = { Authorization: `Firebase ${token}` }
      const bearer = { Authorization: `Bearer ${token}` }
      const documents = `${FIRESTORE}/v1/projects/demo-portee/databases/(default)/documents`
      const status = async (request: Promise<Response>) => (await request).status
      return {
        // Cloud Storage (Firebase endpoint, security rules).
        readOriginal: await status(fetch(`${STORAGE}/v0/b/${BUCKET}/o/${encodeURIComponent(film.storagePath)}?alt=media`, { headers: firebase })),
        readThumbnail: await status(fetch(`${STORAGE}/v0/b/${BUCKET}/o/${encodeURIComponent(`users/${ownerUid}/thumbnails/${film.id}.webp`)}?alt=media`, { headers: firebase })),
        listFolder: await status(fetch(`${STORAGE}/v0/b/${BUCKET}/o?prefix=${encodeURIComponent(`users/${ownerUid}/`)}`, { headers: firebase })),
        // Same protocol as the application (resumable upload); the rules are checked when the upload completes.
        overwrite: await (async () => {
          const start = await fetch(`${STORAGE}/v0/b/${BUCKET}/o?name=${encodeURIComponent(film.storagePath)}`, {
            method: 'POST',
            headers: {
              ...firebase,
              'X-Goog-Upload-Protocol': 'resumable',
              'X-Goog-Upload-Command': 'start',
              'X-Goog-Upload-Header-Content-Length': '1',
              'X-Goog-Upload-Header-Content-Type': 'video/mp4',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ name: film.storagePath, contentType: 'video/mp4' }),
          })
          const session = start.headers.get('X-Goog-Upload-URL')
          if (!start.ok || !session) return start.status
          const chunk = await fetch(session, { method: 'POST', headers: { ...firebase, 'X-Goog-Upload-Command': 'upload, finalize', 'X-Goog-Upload-Offset': '0' }, body: 'x' })
          return chunk.status
        })(),
        // Firestore (security rules).
        readDocument: await status(fetch(`${documents}/users/${ownerUid}/media/${film.id}`, { headers: bearer })),
        listCollection: await status(fetch(`${documents}/users/${ownerUid}/media`, { headers: bearer })),
        writeDocument: await status(
          fetch(`${documents}/users/${ownerUid}/media/${film.id}?updateMask.fieldPaths=title`, {
            method: 'PATCH',
            headers: { ...bearer, 'Content-Type': 'application/json' },
            body: JSON.stringify({ fields: { title: { stringValue: 'piraté' } } }),
          }),
        ),
        // Functions: signed URLs only for the caller's own media.
        signUrl: await (
          await fetch('http://127.0.0.1:5001/demo-portee/europe-west9/getMediaUrls', {
            method: 'POST',
            headers: { ...bearer, 'Content-Type': 'application/json' },
            body: JSON.stringify({ data: { requests: [{ id: film.id, purpose: 'download' }] } }),
          })
        ).json(),
        purge: await (
          await fetch('http://127.0.0.1:5001/demo-portee/europe-west9/purgeMedia', {
            method: 'POST',
            headers: { ...bearer, 'Content-Type': 'application/json' },
            body: JSON.stringify({ data: { ids: [film.id] } }),
          })
        ).json(),
      }
    },
    { token, ownerUid, film: { id: film.id, storagePath: film.storagePath }, STORAGE, FIRESTORE, BUCKET },
  )
  expect(attempts.readOriginal).toBe(403)
  expect(attempts.readThumbnail).toBe(403)
  expect(attempts.listFolder).toBe(403)
  expect(attempts.overwrite).toBe(403)
  expect(attempts.readDocument).toBe(403)
  expect(attempts.listCollection).toBe(403)
  expect(attempts.writeDocument).toBe(403)
  expect(attempts.signUrl.result.urls[0]).toMatchObject({ id: film.id, error: 'not-found' })
  expect(attempts.signUrl.result.urls[0].url).toBeUndefined()
  // Purging only ever looks into the caller's own library: nothing to delete there.
  expect(attempts.purge.result).toMatchObject({ purged: 0 })

  // Nothing changed for the owner.
  const after = await findMedia(ownerUid, 'Le Voyage')
  expect(after.status).toBe('ready')
  expect(after.title).toBe('Le Voyage')
  expect(await storedObjectSha256(film.storagePath)).toBe(await fileSha256(fixture('Le Voyage (2024).mp4')))
  await owner.page.goto(`/films/${film.id}`)
  await expect(owner.page.getByRole('heading', { name: 'Le Voyage', level: 1 })).toBeVisible()
})
