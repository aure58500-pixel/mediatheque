/**
 * Trash: moving to the trash (with undo), restoring, permanent deletion of a
 * single item and emptying the trash. A permanent deletion removes the files
 * from Cloud Storage, leaves a tombstone so other devices learn about it, and
 * frees the user's storage usage.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { FIRESTORE, USERS, confirmImport, currentUser, findMedia, listMedia, newApp, shot, signIn, storedObjectSha256, waitForUploads } from './helpers'

test.describe.configure({ mode: 'serial' })

let context: BrowserContext
let page: Page
let uid: string

test.beforeAll(async ({ browser }) => {
  ;({ context, page } = await newApp(browser))
  await signIn(page, USERS.owner)
  ;({ uid } = await currentUser(page))
})
test.afterAll(async () => context.close())

async function usage(): Promise<{ bytes: number; files: number }> {
  const response = await fetch(`${FIRESTORE}/v1/projects/demo-portee/databases/(default)/documents/users/${uid}`, { headers: { Authorization: 'Bearer owner' } })
  const fields = ((await response.json()) as { fields: { usage: { mapValue: { fields: Record<string, { integerValue?: string; doubleValue?: number }> } } } }).fields.usage.mapValue.fields
  const value = (entry: { integerValue?: string; doubleValue?: number } | undefined) => Number(entry?.integerValue ?? entry?.doubleValue ?? 0)
  return { bytes: value(fields.bytes), files: value(fields.files) }
}

/** Drops generated text files on the Documents page and imports them. */
async function importDocuments(names: string[]) {
  await page.goto('/documents')
  await expect(page.getByRole('heading', { name: 'Documents', level: 1 })).toBeVisible()
  await page.waitForTimeout(300)
  const transfer = await page.evaluateHandle((files) => {
    const data = new DataTransfer()
    for (const name of files) data.items.add(new File([`${name}\n${'contenu de test\n'.repeat(200)}`], `${name}.txt`, { type: 'text/plain' }))
    return data
  }, names)
  await page.dispatchEvent('main', 'dragenter', { dataTransfer: transfer })
  await page.dispatchEvent('main', 'drop', { dataTransfer: transfer })
  await confirmImport(page, names.length)
  await waitForUploads(page)
}

test('mettre à la corbeille, annuler, restaurer', async () => {
  await importDocuments(['Brouillon'])
  const item = await findMedia(uid, 'Brouillon')

  await page.getByRole('button', { name: 'Actions pour « Brouillon »' }).click()
  await page.getByRole('menuitem', { name: 'Mettre à la corbeille' }).click()
  await expect(page.getByText('« Brouillon » est dans la corbeille')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Brouillon', exact: true })).toHaveCount(0)
  // “Annuler” in the notification puts it back at once.
  await page.getByRole('button', { name: 'Annuler' }).click()
  await expect(page.getByRole('button', { name: 'Brouillon', exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Actions pour « Brouillon »' }).click()
  await page.getByRole('menuitem', { name: 'Mettre à la corbeille' }).click()
  await page.goto('/corbeille')
  await expect(page.getByText('Brouillon', { exact: true })).toBeVisible()
  await expect(page.getByText(/suppression définitive après 30 jours/)).toBeVisible()
  await shot(page, '60-corbeille')
  // The file is still stored while the item is in the trash.
  expect(await storedObjectSha256(item.storagePath)).not.toBeNull()
  await page.getByRole('button', { name: 'Restaurer', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'La corbeille est vide' })).toBeVisible()
  await page.goto('/documents')
  await expect(page.getByRole('button', { name: 'Brouillon', exact: true })).toBeVisible()
})

test('suppression définitive : fichiers effacés de Cloud Storage, espace libéré, pierre tombale', async () => {
  const item = await findMedia(uid, 'Brouillon')
  const before = await usage()
  await page.getByRole('button', { name: 'Actions pour « Brouillon »' }).click()
  await page.getByRole('menuitem', { name: 'Mettre à la corbeille' }).click()
  await page.goto('/corbeille')
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click()
  const confirm = page.getByRole('alertdialog', { name: 'Supprimer définitivement ?' })
  await expect(confirm).toBeVisible()
  await confirm.getByRole('button', { name: 'Supprimer définitivement' }).click()
  await expect(page.getByText('Supprimé définitivement')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'La corbeille est vide' })).toBeVisible()

  expect(await storedObjectSha256(item.storagePath)).toBeNull()
  expect(await storedObjectSha256(`users/${uid}/thumbnails/${item.id}.webp`)).toBeNull()
  const tombstone = (await listMedia(uid)).find((entry) => entry.id === item.id)
  expect(tombstone).toMatchObject({ status: 'purged' })
  expect(tombstone).not.toHaveProperty('title')
  const after = await usage()
  expect(after.bytes).toBe(before.bytes - item.file.size)
  expect(after.files).toBe(before.files - 1)
})

test('vider la corbeille supprime tout, après confirmation', async () => {
  await importDocuments(['Ancien 1', 'Ancien 2'])
  for (const name of ['Ancien 1', 'Ancien 2']) {
    await page.getByRole('button', { name: `Actions pour « ${name} »` }).click()
    await page.getByRole('menuitem', { name: 'Mettre à la corbeille' }).click()
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
  }
  const items = await Promise.all(['Ancien 1', 'Ancien 2'].map((name) => findMedia(uid, name)))
  await page.goto('/parametres')
  await expect(page.getByRole('link', { name: 'Ouvrir (2)' })).toBeVisible()
  await page.goto('/corbeille')
  await page.getByRole('button', { name: 'Vider la corbeille' }).click()
  const confirm = page.getByRole('alertdialog', { name: 'Supprimer définitivement 2 éléments ?' })
  await confirm.getByRole('button', { name: 'Supprimer définitivement' }).click()
  await expect(page.getByText('2 éléments supprimés définitivement')).toBeVisible()
  for (const item of items) expect(await storedObjectSha256(item.storagePath)).toBeNull()
})
