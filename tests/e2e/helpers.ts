import { createHash } from 'node:crypto'
import { createReadStream, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'

export const USERS = {
  owner: { email: 'camille@example.com', name: 'Camille Martin' },
  friend: { email: 'alex@example.com', name: 'Alex Durand' },
  intruder: { email: 'intrus@example.com', name: 'Paul Intrus' },
} as const

export type TestUser = (typeof USERS)[keyof typeof USERS]

export const STORAGE = 'http://127.0.0.1:9199'
export const FIRESTORE = 'http://127.0.0.1:8085'
export const BUCKET = 'demo-portee.appspot.com'

export const fixture = (name: string) => join(process.cwd(), 'test-results', 'fixtures', name)

const SCREENSHOTS = process.env.E2E_SCREENSHOTS ?? join(process.cwd(), 'test-results', 'screenshots')

/** Full-page capture, named after the device (Playwright project) and the screen. */
export async function shot(page: Page, name: string, options: { fullPage?: boolean } = {}) {
  mkdirSync(SCREENSHOTS, { recursive: true })
  await page.waitForTimeout(400) // end of entrance animations
  await page.screenshot({ path: join(SCREENSHOTS, `${test.info().project.name}-${name}.png`), fullPage: options.fullPage ?? false })
}

/** Records Content Security Policy violations of the application pages. */
async function watchCsp(context: BrowserContext) {
  await context.addInitScript(() => {
    const violations: string[] = []
    ;(window as unknown as { __csp: string[] }).__csp = violations
    document.addEventListener('securitypolicyviolation', (event) => violations.push(`${event.violatedDirective} ${event.blockedURI}`))
  })
}

/** Violations reported in the console, frames included (EPUB pages are sandboxed frames without scripts). */
const consoleCsp = new WeakMap<Page, string[]>()

export async function expectNoCspViolation(page: Page) {
  const violations = await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? [])
  expect([...violations, ...(consoleCsp.get(page) ?? [])], 'violations de la politique de sécurité du contenu').toEqual([])
}

/** New browser context with the device of the current project (a second device for sync tests). */
export async function newApp(browser: Browser, options: Parameters<Browser['newContext']>[0] = {}) {
  const use = test.info().project.use
  const context = await browser.newContext({
    baseURL: use.baseURL,
    locale: use.locale,
    timezoneId: use.timezoneId,
    viewport: use.viewport,
    deviceScaleFactor: use.deviceScaleFactor,
    isMobile: use.isMobile,
    hasTouch: use.hasTouch,
    userAgent: use.userAgent,
    acceptDownloads: true,
    ...options,
  })
  await watchCsp(context)
  const page = await context.newPage()
  // Browser errors end up in the test output: the first clue when a scenario fails.
  const csp: string[] = []
  consoleCsp.set(page, csp)
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    const text = message.text()
    if (text.includes('Content Security Policy')) csp.push(text)
    // Scripts inside books never run (sandboxed frame): expected, not worth a line each.
    if (!text.startsWith('Blocked script execution in')) console.log(`[navigateur] ${text}`)
  })
  page.on('pageerror', (error) => console.log(`[navigateur] ${error.message}`))
  return { context, page }
}

/**
 * Google sign-in through the Auth emulator popup: creates the account the
 * first time, then picks it from the emulator's account list.
 */
export async function signIn(page: Page, user: TestUser, { expectAccess = true } = {}) {
  if (!/127\.0\.0\.1:5050/.test(page.url())) await page.goto('/')
  const button = page.getByRole('button', { name: 'Continuer avec Google' })
  await expect(button).toBeVisible()
  const [popup] = await Promise.all([page.waitForEvent('popup'), button.click()])
  await popup.waitForLoadState('domcontentloaded')
  await expect(popup.locator('#add-account-button')).toBeVisible()
  const existing = popup.locator('#accounts-list li', { hasText: user.email })
  if (await existing.count()) {
    await existing.first().click()
  } else {
    await popup.locator('#add-account-button').click()
    await popup.locator('#email-input').fill(user.email)
    await popup.locator('#display-name-input').fill(user.name)
    await popup.locator('#sign-in').click()
  }
  await popup.waitForEvent('close')
  if (expectAccess) await expect(page.getByRole('navigation', { name: 'Navigation principale' }).first()).toBeVisible({ timeout: 60_000 })
  else await expect(page.getByRole('heading', { name: 'Accès non autorisé' })).toBeVisible({ timeout: 60_000 })
}

/** Firebase user of the page (from the SDK's IndexedDB persistence). */
export async function currentUser(page: Page): Promise<{ uid: string; token: string }> {
  return page.evaluate(
    () =>
      new Promise<{ uid: string; token: string }>((resolve, reject) => {
        const open = indexedDB.open('firebaseLocalStorageDb')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const request = open.result.transaction('firebaseLocalStorage', 'readonly').objectStore('firebaseLocalStorage').getAll()
          request.onsuccess = () => {
            const entry = (request.result as Array<{ fbase_key: string; value: { uid: string; stsTokenManager: { accessToken: string } } }>).find((row) =>
              row.fbase_key.startsWith('firebase:authUser:'),
            )
            if (!entry) reject(new Error('Utilisateur absent'))
            else resolve({ uid: entry.value.uid, token: entry.value.stsTokenManager.accessToken })
          }
        }
      }),
  )
}

/** Media documents of a user, read with the emulator's administrator access (bypasses the rules). */
export async function listMedia(uid: string): Promise<Array<Record<string, unknown> & { id: string }>> {
  const response = await fetch(`${FIRESTORE}/v1/projects/demo-portee/databases/(default)/documents/users/${uid}/media?pageSize=300`, {
    headers: { Authorization: 'Bearer owner' },
  })
  const body = (await response.json()) as { documents?: Array<{ name: string; fields: Record<string, unknown> }> }
  const decode = (value: Record<string, unknown>): unknown => {
    if ('stringValue' in value) return value.stringValue
    if ('integerValue' in value) return Number(value.integerValue)
    if ('doubleValue' in value) return value.doubleValue
    if ('booleanValue' in value) return value.booleanValue
    if ('nullValue' in value) return null
    if ('timestampValue' in value) return value.timestampValue
    if ('arrayValue' in value) return ((value.arrayValue as { values?: Record<string, unknown>[] }).values ?? []).map(decode)
    if ('mapValue' in value) {
      const fields = (value.mapValue as { fields?: Record<string, Record<string, unknown>> }).fields ?? {}
      return Object.fromEntries(Object.entries(fields).map(([key, entry]) => [key, decode(entry)]))
    }
    return undefined
  }
  return (body.documents ?? []).map((document) => ({
    id: document.name.split('/').at(-1)!,
    ...(Object.fromEntries(Object.entries(document.fields).map(([key, value]) => [key, decode(value as Record<string, unknown>)])) as Record<string, unknown>),
  }))
}

export async function findMedia(uid: string, title: string) {
  const media = await listMedia(uid)
  const item = media.find((entry) => entry.title === title && entry.status !== 'purged')
  if (!item) throw new Error(`Média « ${title} » introuvable (${media.map((entry) => entry.title).join(', ')})`)
  return item as Record<string, unknown> & { id: string; storagePath: string; status: string; file: { size: number } }
}

/** Downloads an object from the Storage emulator as administrator and hashes it. */
export async function storedObjectSha256(path: string): Promise<string | null> {
  const response = await fetch(`${STORAGE}/v0/b/${BUCKET}/o/${encodeURIComponent(path)}?alt=media`, { headers: { Authorization: 'Bearer owner' } })
  if (response.status === 404) return null
  expect(response.ok, `lecture de ${path}`).toBe(true)
  const hash = createHash('sha256')
  const reader = response.body!.getReader()
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    hash.update(value)
  }
  return hash.digest('hex')
}

export function fileSha256(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')))
      .on('error', reject)
  })
}

/** Chooses files with the page's “Importer” button (the real file picker flow). */
export async function chooseFiles(page: Page, trigger: () => Promise<void>, names: string[]) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), trigger()])
  await chooser.setFiles(names.map(fixture))
}

export const importDialog = (page: Page) => page.getByRole('dialog', { name: 'Importer dans votre médiathèque' })

/** Waits for the analysis of every staged file, then starts the upload. */
export async function confirmImport(page: Page, expected: number) {
  const dialog = importDialog(page)
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText(/^Analyse de \d+ fichier/)).toHaveCount(0, { timeout: 60_000 })
  await expect(dialog.getByRole('button', { name: expected > 1 ? `Importer ${expected} fichiers` : 'Importer', exact: true })).toBeEnabled()
  await dialog.getByRole('button', { name: expected > 1 ? `Importer ${expected} fichiers` : 'Importer', exact: true }).click()
  await expect(dialog).toBeHidden()
}

export const uploadPanel = (page: Page) => page.getByRole('region', { name: 'Imports' })

export async function waitForUploads(page: Page, timeout = 120_000) {
  const panel = uploadPanel(page)
  await expect(panel.getByText('Imports terminés')).toBeVisible({ timeout })
  await expect(panel.getByText('Erreur')).toHaveCount(0)
  await panel.getByRole('button', { name: 'Fermer' }).click()
  await expect(panel).toBeHidden()
}

/** Imports files from a category page, through its “Importer” button. */
/** Subtitle files travel with their video: they are not rows of the import dialog. */
const mediaCount = (names: string[]) => names.filter((name) => !/\.(srt|vtt)$/i.test(name)).length

export async function importFrom(page: Page, route: string, names: string[], { expected = mediaCount(names) } = {}) {
  await page.goto(route)
  await chooseFiles(page, () => page.getByRole('button', { name: 'Importer', exact: true }).first().click(), names)
  await confirmImport(page, expected)
  await waitForUploads(page)
}

/** Imports the files unless a ready media with this title already exists (specs can run alone). */
export async function ensureImported(page: Page, uid: string, title: string, route: string, names: string[]) {
  const media = await listMedia(uid)
  if (media.some((entry) => entry.title === title && entry.status === 'ready' && entry.deletedAt === null)) return
  await importFrom(page, route, names)
}

/** Scores are imported from the Partitions page, whose button opens the dialog first. */
export async function ensureScore(page: Page, uid: string, title: string, name: string) {
  const media = await listMedia(uid)
  if (media.some((entry) => entry.title === title && entry.status === 'ready' && entry.deletedAt === null)) return
  await page.goto('/bibliotheque')
  await page.getByRole('button', { name: 'Importer', exact: true }).first().click()
  await chooseFiles(page, () => importDialog(page).getByRole('button', { name: /parcourez vos fichiers/ }).click(), [name])
  await confirmImport(page, 1)
  await waitForUploads(page)
}

/** State of the page's <video> element. */
export function videoState(page: Page) {
  return page.locator('video').evaluate((video: HTMLVideoElement) => ({
    time: video.currentTime,
    paused: video.paused,
    rate: video.playbackRate,
    duration: video.duration,
    src: video.currentSrc,
    tracks: Array.from(video.textTracks).map((track) => ({ label: track.label, mode: track.mode, cues: track.cues?.length ?? 0 })),
  }))
}

/** Moves the pointer over the player so its auto-hidden controls come back. */
export async function showPlayerControls(page: Page) {
  const size = page.viewportSize() ?? { width: 1280, height: 800 }
  await page.mouse.move(size.width / 2, size.height / 2)
  await page.mouse.move(size.width / 2 + 12, size.height / 2 + 8)
}

/** Position read from a slider's accessible value text (« 1:05 sur 2:00 »). */
export async function sliderSeconds(page: Page, label: string): Promise<number> {
  const text = (await page.getByRole('slider', { name: label }).first().getAttribute('aria-valuetext')) ?? ''
  const clock = text.split(' sur ')[0]
  return clock.split(':').reduce((total, part) => total * 60 + Number(part), 0)
}
