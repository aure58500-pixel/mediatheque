/**
 * Two devices signed in with the same account (a computer and a phone):
 * changes appear on the other device without reloading, playback resumes on
 * the other device where it stopped, preferences follow the user.
 */
import { devices, expect, test, type BrowserContext, type Page } from '@playwright/test'
import { USERS, confirmImport, currentUser, ensureImported, findMedia, newApp, shot, signIn, videoState, waitForUploads } from './helpers'

test.describe.configure({ mode: 'serial' })

let desktop: { context: BrowserContext; page: Page }
let phone: { context: BrowserContext; page: Page }
let uid: string

test.beforeAll(async ({ browser }) => {
  desktop = await newApp(browser)
  const { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent } = devices['Pixel 7']
  phone = await newApp(browser, { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent })
  await signIn(desktop.page, USERS.owner)
  await signIn(phone.page, USERS.owner)
  ;({ uid } = await currentUser(desktop.page))
  await ensureImported(desktop.page, uid, 'Le Voyage', '/films', ['Le Voyage (2024).mp4'])
  await ensureImported(desktop.page, uid, 'Vacances en famille', '/videos', ['Vacances en famille.webm', 'Concert.mkv'])
})
test.afterAll(async () => {
  await desktop.context.close()
  await phone.context.close()
})

test('un ajout aux favoris apparaît sur l’autre appareil sans recharger', async () => {
  await phone.page.goto('/favoris')
  await desktop.page.goto('/videos')
  const card = desktop.page.getByRole('button', { name: 'Ajouter « Vacances en famille » aux favoris' })
  await card.click()
  await expect(desktop.page.getByRole('button', { name: 'Retirer « Vacances en famille » des favoris' })).toBeVisible()
  await expect(phone.page.getByRole('region', { name: 'Vidéos' }).getByRole('button', { name: 'Vacances en famille', exact: true })).toBeVisible({ timeout: 15_000 })
  await shot(phone.page, '40-synchro-favori-telephone')
  await desktop.page.getByRole('button', { name: 'Retirer « Vacances en famille » des favoris' }).click()
  await expect(phone.page.getByRole('region', { name: 'Vidéos' })).toHaveCount(0, { timeout: 15_000 })
})

test('un fichier importé sur l’ordinateur s’affiche sur le téléphone', async () => {
  await phone.page.goto('/documents')
  await desktop.page.goto('/documents')
  await expect(desktop.page.getByRole('heading', { name: 'Documents', level: 1 })).toBeVisible()
  await expect(phone.page.getByRole('heading', { name: 'Documents', level: 1 })).toBeVisible()
  const transfer = await desktop.page.evaluateHandle(() => {
    const data = new DataTransfer()
    data.items.add(new File(['Synchronisé entre appareils.\n'], 'Liste partagée.txt', { type: 'text/plain' }))
    return data
  })
  await desktop.page.dispatchEvent('main', 'dragenter', { dataTransfer: transfer })
  await desktop.page.dispatchEvent('main', 'drop', { dataTransfer: transfer })
  await confirmImport(desktop.page, 1)
  await waitForUploads(desktop.page)
  await expect(phone.page.getByRole('button', { name: 'Liste partagée', exact: true })).toBeVisible({ timeout: 15_000 })
})

test('la lecture commencée sur l’ordinateur reprend au même endroit sur le téléphone', async () => {
  const page = desktop.page
  await page.goto('/films')
  await page.getByRole('button', { name: 'Le Voyage', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Le Voyage', level: 1 })).toBeVisible()
  // Start from the beginning whatever earlier scenarios left.
  const fromStart = page.getByRole('button', { name: 'Depuis le début' })
  if (await fromStart.count()) await fromStart.click()
  else await page.getByRole('button', { name: 'Lire', exact: true }).click()
  await expect.poll(async () => (await videoState(page)).time, { timeout: 30_000 }).toBeGreaterThan(0.5)
  await page.keyboard.press('l')
  await page.keyboard.press('l')
  await page.keyboard.press('l')
  await expect.poll(async () => (await videoState(page)).time).toBeGreaterThan(30)
  await page.keyboard.press('k')
  await expect.poll(async () => (await videoState(page)).paused).toBe(true)
  const stoppedAt = Math.floor((await videoState(page)).time) - 1
  await expect.poll(async () => ((await findMedia(uid, 'Le Voyage')).progress as { position: number } | null)?.position ?? 0).toBeGreaterThanOrEqual(stoppedAt)

  // On the phone: the home page offers to resume, and the player starts at the same second.
  const mobile = phone.page
  await mobile.goto('/')
  const resume = mobile.getByRole('region', { name: 'Reprendre' })
  await expect(resume.getByRole('button', { name: 'Le Voyage', exact: true })).toBeVisible({ timeout: 15_000 })
  await shot(mobile, '41-synchro-reprendre-telephone')
  await resume.getByRole('button', { name: 'Le Voyage', exact: true }).click()
  await mobile.getByRole('button', { name: 'Reprendre' }).click()
  await expect(mobile.getByText(/^Reprise à 0:\d\d$/)).toBeVisible()
  await expect.poll(async () => (await videoState(mobile)).time).toBeGreaterThanOrEqual(stoppedAt)
  await shot(mobile, '42-synchro-lecture-telephone')
  await mobile.locator('video').evaluate((video: HTMLVideoElement) => video.pause())
})

test('les préférences suivent l’utilisateur d’un appareil à l’autre', async () => {
  await desktop.page.goto('/parametres')
  await phone.page.goto('/')
  await desktop.page.getByRole('radio', { name: 'Sombre' }).click()
  await expect(desktop.page.locator('html')).toHaveClass(/\bdark\b/)
  await expect(phone.page.locator('html')).toHaveClass(/\bdark\b/, { timeout: 20_000 })
  await shot(phone.page, '43-synchro-theme-sombre')
  await desktop.page.getByRole('radio', { name: 'Clair' }).click()
  await expect(phone.page.locator('html')).not.toHaveClass(/\bdark\b/, { timeout: 20_000 })
})
