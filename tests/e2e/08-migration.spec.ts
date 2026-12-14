/**
 * Moving an existing score library to the cloud, without losing anything:
 * - from the local edition (the GitHub Pages site): backup ZIP exported there,
 *   then imported in the cloud settings, run twice to show nothing is duplicated;
 * - from this browser's own local library (IndexedDB of the same address),
 *   with its collections and favourites, the local copy being left untouched.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { FIRESTORE, USERS, currentUser, fileSha256, findMedia, fixture, newApp, shot, signIn, storedObjectSha256 } from './helpers'

test.describe.configure({ mode: 'serial' })

const LOCAL = 'http://127.0.0.1:4173'
const BACKUP = join(process.cwd(), 'test-results', 'sauvegarde-locale.zip')

let context: BrowserContext
let page: Page
let uid: string

test.beforeAll(async ({ browser }) => {
  ;({ context, page } = await newApp(browser))
  await signIn(page, USERS.owner)
  ;({ uid } = await currentUser(page))
})
test.afterAll(async () => context.close())

test('édition locale (GitHub Pages) : import d’une partition, favori, export de la sauvegarde', async ({ browser }) => {
  const local = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 900 }, locale: 'fr-FR' })
  const tab = await local.newPage()
  await tab.goto(`${LOCAL}/bibliotheque`)
  await expect(tab.getByRole('heading', { name: 'Bibliothèque', level: 1 })).toBeVisible()
  await tab.getByRole('button', { name: 'Importer', exact: true }).click()
  const dialog = tab.getByRole('dialog', { name: 'Importer des partitions' })
  const [chooser] = await Promise.all([tab.waitForEvent('filechooser'), dialog.getByRole('button', { name: /parcourez vos fichiers/ }).click()])
  await chooser.setFiles(fixture('Prelude.pdf'))
  await dialog.getByRole('button', { name: 'Importer la partition' }).click()
  await tab.getByRole('button', { name: 'Ajouter « Prelude » aux favoris' }).first().click()
  await expect(tab.getByRole('button', { name: 'Retirer « Prelude » des favoris' }).first()).toBeVisible()

  await tab.goto(`${LOCAL}/parametres`)
  const [download] = await Promise.all([tab.waitForEvent('download'), tab.getByRole('button', { name: 'Exporter…' }).click()])
  expect(download.suggestedFilename()).toMatch(/^portee-sauvegarde-\d{4}-\d{2}-\d{2}\.zip$/)
  await download.saveAs(BACKUP)
  await local.close()
})

test('import de la sauvegarde dans le compte Google Cloud, sans doublon à la deuxième fois', async () => {
  await page.goto('/parametres')
  const group = page.getByRole('region', { name: 'Migration et sauvegardes' })
  const importBackup = async () => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), group.getByRole('button', { name: 'Choisir le fichier…' }).click()])
    await chooser.setFiles(BACKUP)
  }
  await importBackup()
  await expect(group.getByText('1 copiée, 0 déjà présente.')).toBeVisible({ timeout: 60_000 })
  await shot(page, '70-migration-sauvegarde')

  const score = await findMedia(uid, 'Prelude')
  expect(score.kind).toBe('score')
  expect(score.favoritedAt).toBeTruthy()
  expect(await storedObjectSha256(score.storagePath)).toBe(await fileSha256(fixture('Prelude.pdf')))

  // Running it again (after an interruption, for example) copies nothing twice.
  await importBackup()
  await expect(group.getByText('0 copiée, 1 déjà présente.')).toBeVisible({ timeout: 60_000 })
  await page.goto('/bibliotheque')
  await expect(page.getByText('Prelude').first()).toBeVisible()
})

test('copie de la bibliothèque locale de ce navigateur (IndexedDB), collections et favoris compris', async () => {
  const bytes = readFileSync(fixture('Nocturne.pdf'))
  const hash = createHash('sha256').update(bytes).digest('hex')
  await page.goto('/parametres')
  // A library left by the local edition on this address (same schema as src/lib/storage/indexeddb).
  await page.evaluate(
    async ({ data, hash }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('portee', 1)
        request.onupgradeneeded = () => {
          const scores = request.result.createObjectStore('scores', { keyPath: 'id' })
          scores.createIndex('by-hash', 'file.hash')
          scores.createIndex('by-collection', 'collectionIds', { multiEntry: true })
          request.result.createObjectStore('collections', { keyPath: 'id' })
          request.result.createObjectStore('blobs')
        }
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const now = Date.now()
      const tx = db.transaction(['scores', 'collections', 'blobs'], 'readwrite')
      tx.objectStore('collections').put({ id: 'local-piano', name: 'Piano', createdAt: now, updatedAt: now })
      tx.objectStore('scores').put({
        id: 'local-nocturne',
        title: 'Nocturne',
        artist: 'Chopin',
        kind: 'pdf',
        pageCount: 1,
        aspectRatio: 595 / 842,
        file: { name: 'Nocturne.pdf', type: 'application/pdf', size: data.length, hash },
        collectionIds: ['local-piano'],
        favoritedAt: now,
        createdAt: now,
        updatedAt: now,
        lastOpenedAt: null,
        reading: null,
        autoScrollSpeed: 1.4,
      })
      tx.objectStore('blobs').put({ blob: new Blob([new Uint8Array(data)], { type: 'application/pdf' }) }, 'scores/local-nocturne/original')
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve
        tx.onerror = () => reject(tx.error)
      })
      db.close()
    },
    { data: Array.from(bytes), hash },
  )
  await page.reload()
  const group = page.getByRole('region', { name: 'Migration et sauvegardes' })
  await expect(group.getByText(/1\spartition enregistrée dans ce navigateur/)).toBeVisible()
  await group.getByRole('button', { name: 'Copier dans mon compte' }).click()
  await expect(group.getByText('1 copiée, 0 déjà présente.')).toBeVisible({ timeout: 60_000 })

  const score = await findMedia(uid, 'Nocturne')
  expect(score.favoritedAt).toBeTruthy()
  expect(score.autoScrollSpeed).toBe(1.4)
  expect(await storedObjectSha256(score.storagePath)).toBe(hash)
  const collections = (await (
    await fetch(`${FIRESTORE}/v1/projects/demo-portee/databases/(default)/documents/users/${uid}/collections`, { headers: { Authorization: 'Bearer owner' } })
  ).json()) as { documents?: Array<{ name: string; fields: { name: { stringValue: string } } }> }
  const piano = collections.documents?.find((document) => document.fields.name.stringValue === 'Piano')
  expect(piano).toBeDefined()
  expect(score.collectionIds).toEqual([piano!.name.split('/').at(-1)])

  // The local copy is never deleted.
  const left = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const request = indexedDB.open('portee', 1)
        request.onsuccess = () => {
          const count = request.result.transaction('scores').objectStore('scores').count()
          count.onsuccess = () => resolve(count.result)
        }
      }),
  )
  expect(left).toBe(1)
})

test('sauvegarde des métadonnées : téléchargée et copiée dans l’espace privé, deux fois de suite', async () => {
  await page.goto('/parametres')
  const group = page.getByRole('region', { name: 'Migration et sauvegardes' })
  for (let run = 0; run < 2; run++) {
    const [download] = await Promise.all([page.waitForEvent('download'), group.getByRole('button', { name: 'Exporter' }).click()])
    await expect(page.getByText('Métadonnées exportées et sauvegardées dans votre espace')).toBeVisible()
    const saved = join(process.cwd(), 'test-results', `metadonnees-${run}.json`)
    await download.saveAs(saved)
    const payload = JSON.parse(readFileSync(saved, 'utf8')) as { app: string; media: Array<{ title?: string }> }
    expect(payload.app).toBe('portee')
    expect(payload.media.some((item) => item.title === 'Nocturne')).toBe(true)
    await page.waitForTimeout(1_100) // distinct file names (one per second)
  }
  const listing = (await (
    await fetch(`http://127.0.0.1:9199/v0/b/demo-portee.appspot.com/o?prefix=${encodeURIComponent(`users/${uid}/metadata/`)}`, { headers: { Authorization: 'Bearer owner' } })
  ).json()) as { items?: Array<{ name: string }> }
  expect(listing.items?.length).toBe(2)
})
