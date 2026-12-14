/**
 * Large file (≈ 600 Mio, about 75 chunks of 8 Mio): direct resumable upload
 * with progress, interruption (tab reloaded in the middle of the upload) and
 * resume from the last byte stored, integrity check, then streaming through
 * HTTP Range requests, seeking far into the file, and recovery when a signed
 * URL has expired.
 */
import { statSync } from 'node:fs'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import {
  USERS,
  chooseFiles,
  confirmImport,
  currentUser,
  expectNoCspViolation,
  fileSha256,
  findMedia,
  fixture,
  importDialog,
  newApp,
  shot,
  signIn,
  storedObjectSha256,
  uploadPanel,
  videoState,
  waitForUploads,
} from './helpers'

test.describe.configure({ mode: 'serial' })

const NAME = 'Grand Film (2026).mp4'
const CHUNK = 8 * 1024 * 1024

let context: BrowserContext
let page: Page
let uid: string
let size: number

test.beforeAll(async ({ browser }) => {
  ;({ context, page } = await newApp(browser))
  await signIn(page, USERS.owner)
  ;({ uid } = await currentUser(page))
  size = statSync(fixture(NAME)).size
})
test.afterAll(async () => context.close())

test('import d’un grand film : progression, coupure en cours d’envoi, reprise sans repartir de zéro', async () => {
  test.setTimeout(12 * 60_000)
  // A home connection rather than the local emulator's speed: 25 Mio/s upstream, so the cut
  // happens early in the file and most of it is sent after the resume.
  const network = await context.newCDPSession(page)
  await network.send('Network.emulateNetworkConditions', { offline: false, latency: 20, downloadThroughput: -1, uploadThroughput: 25 * 1024 * 1024 })
  await page.goto('/films')
  await chooseFiles(page, () => page.getByRole('button', { name: 'Importer', exact: true }).first().click(), [NAME])
  await expect(importDialog(page).getByRole('textbox', { name: 'Titre' })).toHaveValue('Grand Film')
  await confirmImport(page, 1)

  const panel = uploadPanel(page)
  const header = panel.getByText(/^Envoi de 1 fichier · \d+ %$/)
  const percent = async () => Number((await header.textContent().catch(() => ''))?.match(/(\d+) %/)?.[1] ?? 0)
  await expect.poll(percent, { timeout: 5 * 60_000, intervals: [500] }).toBeGreaterThanOrEqual(30)
  // Bytes, speed and remaining time are shown while sending.
  await expect(panel.getByText(/Envoi \d+ % · .+ sur .+ · .+\/s/)).toBeVisible()
  await shot(page, '30-grand-film-envoi')
  const sentBeforeCut = (await percent()) / 100
  expect(sentBeforeCut).toBeLessThan(0.6)

  // The tab is reloaded in the middle of the upload: the browser first asks for confirmation.
  const warned = new Promise<string>((resolve) => page.once('dialog', (dialog) => void dialog.accept().then(() => resolve(dialog.type()))))
  await page.reload()
  expect(await Promise.race([warned, page.waitForTimeout(5_000).then(() => 'aucun avertissement')])).toBe('beforeunload')

  // After the reload the import is listed as interrupted (once it is older than a minute).
  await expect(panel.getByText('1 import interrompu')).toBeVisible({ timeout: 150_000 })
  await expect(panel.getByText(NAME)).toBeVisible()
  await shot(page, '31-grand-film-interrompu')

  await network.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  const offsets: number[] = []
  page.on('request', (request) => {
    const offset = request.headers()['x-goog-upload-offset']
    if (request.method() === 'POST' && offset !== undefined) offsets.push(Number(offset))
  })
  await chooseFiles(page, () => panel.getByRole('button', { name: 'Reprendre' }).click(), [NAME])
  await confirmImport(page, 1)
  await expect(panel.getByText(/· reprise/)).toBeVisible()
  await waitForUploads(page, 10 * 60_000)

  // Resumed where Cloud Storage stopped: the first chunk sent after the cut starts far into the file.
  expect(offsets.length).toBeGreaterThan(0)
  expect(offsets[0]).toBeGreaterThanOrEqual(Math.floor(sentBeforeCut * size) - 2 * CHUNK)
  expect(offsets[0]).toBeGreaterThan(0.2 * size)
  test.info().annotations.push({
    type: 'reprise',
    description: `coupure à ${Math.round(sentBeforeCut * 100)} %, reprise à l’octet ${offsets[0]} sur ${size} (${offsets.length} morceaux envoyés ensuite)`,
  })

  // Byte-for-byte identical to the original, counted once in the user's usage.
  const media = await findMedia(uid, 'Grand Film')
  expect(media.status).toBe('ready')
  expect(media.file.size).toBe(size)
  expect(await storedObjectSha256(media.storagePath)).toBe(await fileSha256(fixture(NAME)))
})

test('streaming du grand film : lecture immédiate et avance à 75 % par requêtes HTTP Range', async () => {
  const responses: Array<{ start: number; status: number }> = []
  page.on('response', (response) => {
    if (!/\/movies\/[^/]+\/original\.mp4\?expires=/.test(response.url())) return
    const range = response.request().headers().range ?? ''
    responses.push({ start: Number(range.match(/bytes=(\d+)-/)?.[1] ?? -1), status: response.status() })
  })
  await page.goto('/films')
  await page.getByRole('button', { name: 'Grand Film', exact: true }).click()
  const clickedAt = Date.now()
  await page.getByRole('button', { name: 'Lire', exact: true }).click()
  await expect.poll(async () => (await videoState(page)).time, { timeout: 30_000 }).toBeGreaterThan(0.5)
  const startup = Date.now() - clickedAt
  expect(startup).toBeLessThan(15_000)

  const { duration } = await videoState(page)
  expect(duration).toBeGreaterThan(100)
  await page.locator('video').evaluate((video: HTMLVideoElement) => (video.currentTime = video.duration * 0.75))
  await expect.poll(async () => (await videoState(page)).time, { timeout: 30_000 }).toBeGreaterThan(duration * 0.75 + 1)

  // Seeking fetched a range near three quarters of the file; nothing was downloaded whole.
  expect(responses.length).toBeGreaterThan(0)
  expect(responses.every((entry) => entry.status === 206)).toBe(true)
  expect(responses.some((entry) => entry.start >= 0.7 * size)).toBe(true)
  test.info().annotations.push({ type: 'streaming', description: `première image après ${startup} ms ; ${responses.length} requêtes Range, toutes en 206` })
  await shot(page, '32-grand-film-lecture')
})

test('URL signée expirée pendant la lecture : nouvelle URL demandée, lecture poursuivie', async () => {
  const { src: expired, duration } = await videoState(page)
  let refused = 0
  let signing = 0
  page.on('request', (request) => {
    if (request.url().includes('/getMediaUrls')) signing += 1
  })
  // Cloud Storage answers 400/403 to an expired V4 signature: simulated here, the emulator does not expire URLs.
  await page.route(
    (url) => url.href === expired,
    async (route) => {
      refused += 1
      await route.fulfill({ status: 403, contentType: 'application/xml', body: '<Error><Code>ExpiredToken</Code></Error>' })
    },
  )
  await page.locator('video').evaluate((video: HTMLVideoElement) => (video.currentTime = video.duration * 0.3))
  await expect.poll(() => refused, { timeout: 30_000 }).toBeGreaterThan(0)
  await expect.poll(async () => (await videoState(page)).src, { timeout: 30_000 }).not.toBe(expired)
  await expect.poll(async () => (await videoState(page)).time, { timeout: 30_000 }).toBeGreaterThan(duration * 0.3 + 1)
  expect(signing).toBeGreaterThan(0)
  await expect(page.getByText(/La lecture a été interrompue|ne peut pas être chargée/)).toHaveCount(0)
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.keyboard.press('k')
  await expectNoCspViolation(page)
})
