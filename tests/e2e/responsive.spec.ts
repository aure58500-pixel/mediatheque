/**
 * Main screens on a computer, a tablet and a phone (one Playwright project
 * per device): navigation adapted to the screen, no horizontal scrolling,
 * players and readers usable, captures for visual review.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { USERS, currentUser, ensureImported, ensureScore, expectNoCspViolation, fixture, importDialog, newApp, shot, signIn, videoState } from './helpers'

test.describe.configure({ mode: 'serial' })

let context: BrowserContext
let page: Page
let device: 'ordinateur' | 'tablette' | 'telephone'

async function expectNoHorizontalScroll() {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow, 'défilement horizontal').toBeLessThanOrEqual(1)
}

test.beforeAll(async ({ browser }) => {
  device = test.info().project.name as typeof device
  ;({ context, page } = await newApp(browser))
})
test.afterAll(async () => context.close())

test('connexion', async () => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Continuer avec Google' })).toBeVisible()
  await expectNoHorizontalScroll()
  await shot(page, '01-connexion')
  await signIn(page, USERS.owner)
  const { uid } = await currentUser(page)
  await ensureImported(page, uid, 'Le Voyage', '/films', ['Le Voyage (2024).mp4'])
  await ensureImported(page, uid, 'Épisode 1', '/series', ['Ma Série S01E01.mp4', 'Ma Série S01E02.mp4', 'Ma Série S01E01.fr.srt'])
  await ensureImported(page, uid, 'Aube', '/musique', ['01 - Aube.mp3', '02 - Zénith.mp3', '03 - Crépuscule.mp3'])
  await ensureImported(page, uid, 'Le Petit Livre', '/livres-audio', ['Le Petit Livre.m4b'])
  await ensureImported(page, uid, 'Contes de la marée', '/livres', ['Contes de la marée.epub', 'Guide du lecteur.pdf'])
  await ensureImported(page, uid, 'Plage', '/photos', ['Plage.jpg', 'Montagne.jpg'])
  await ensureScore(page, uid, 'Romance', 'Romance.pdf')
})

test('navigation adaptée à l’écran', async () => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Camille')
  const tabs = page.getByRole('navigation', { name: 'Navigation principale' })
  if (device === 'telephone') {
    // Bottom tab bar on phones; every category from the “Médiathèque” tab.
    await expect(tabs.getByRole('link', { name: 'Médiathèque' })).toBeVisible()
    await tabs.getByRole('link', { name: 'Médiathèque' }).click()
    await expect(page.getByRole('heading', { name: 'Médiathèque', level: 1 })).toBeVisible()
    await shot(page, '03-mediatheque')
    await page.getByRole('link', { name: 'Films' }).click()
  } else {
    // Side bar: icons only on tablets, labels on computers.
    await expect(tabs.getByRole('link', { name: 'Films' })).toBeVisible()
    await expect(tabs.getByText('Films', { exact: true })).toBeVisible({ visible: device === 'ordinateur' })
    await tabs.getByRole('link', { name: 'Films' }).click()
  }
  await expect(page.getByRole('heading', { name: 'Films', level: 1 })).toBeVisible()
  await expectNoHorizontalScroll()
  await page.goto('/')
  await expectNoHorizontalScroll()
  await shot(page, '02-accueil')
})

test('films, fiche et lecteur vidéo', async () => {
  await page.goto('/films')
  await expectNoHorizontalScroll()
  await shot(page, '04-films')
  await page.getByRole('button', { name: 'Le Voyage', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Le Voyage', level: 1 })).toBeVisible()
  await expectNoHorizontalScroll()
  await shot(page, '05-fiche-film', { fullPage: true })
  await page.getByRole('button', { name: /^(Lire|Reprendre)$/ }).first().click()
  await expect.poll(async () => (await videoState(page)).time, { timeout: 30_000 }).toBeGreaterThan(0.5)
  await page.locator('video').evaluate((video: HTMLVideoElement) => video.pause())
  await expect(page.getByRole('button', { name: 'Lecture', exact: true })).toBeVisible()
  await expect(page.getByRole('slider', { name: 'Position dans la vidéo' })).toBeVisible()
  await expectNoHorizontalScroll()
  await shot(page, '06-lecteur-video')
})

test('séries', async () => {
  await page.goto('/series')
  await page.getByRole('link', { name: /Ma Série/ }).click()
  await expect(page.getByRole('heading', { name: 'Ma Série', level: 1 })).toBeVisible()
  await expectNoHorizontalScroll()
  await shot(page, '07-serie')
})

test('musique, mini-lecteur et lecture en cours', async () => {
  await page.goto('/musique')
  await expectNoHorizontalScroll()
  await page.getByRole('button', { name: 'Écouter', exact: true }).click()
  const opener = page.getByRole('button', { name: 'Ouvrir le lecteur' })
  await expect(opener).toContainText('Aube')
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await expectNoHorizontalScroll()
  await shot(page, '08-musique-mini-lecteur')
  await opener.click()
  const now = page.getByRole('dialog', { name: 'Lecture en cours' })
  await expect(now.getByRole('slider', { name: 'Position de lecture' })).toBeVisible()
  await expect(now.getByRole('button', { name: 'Suivant' })).toBeVisible()
  await shot(page, '09-lecture-en-cours')
  await now.getByRole('button', { name: 'Pause', exact: true }).click()
  await now.getByRole('button', { name: 'Réduire le lecteur' }).click()
})

test('livre audio', async () => {
  await page.goto('/livres-audio')
  await page.getByRole('button', { name: 'Le Petit Livre', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Chapitres' })).toBeVisible()
  await expectNoHorizontalScroll()
  await shot(page, '10-livre-audio', { fullPage: true })
})

test('lecteur EPUB et PDF', async () => {
  await page.goto('/livres')
  await expectNoHorizontalScroll()
  await shot(page, '11-livres')
  await page.getByRole('button', { name: 'Contes de la marée', exact: true }).click()
  await expect(page.frameLocator('iframe[id^="epubjs-view"]').first().locator('body')).toContainText(/marée|phare|retour/i, { timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Table des matières' })).toBeVisible()
  await expectNoHorizontalScroll()
  await shot(page, '12-epub')
  await page.goBack()
  await page.getByRole('button', { name: 'Guide du lecteur', exact: true }).click()
  await expect(page.getByRole('img', { name: /^Page \d sur 6$/ }).first()).toBeVisible({ timeout: 30_000 })
  await shot(page, '13-pdf')
})

test('partitions', async () => {
  await page.goto('/bibliotheque')
  await expect(page.getByRole('heading', { name: 'Partitions', level: 1 })).toBeVisible()
  await expectNoHorizontalScroll()
  await shot(page, '14-partitions')
})

test('photos et visionneuse', async () => {
  await page.goto('/photos')
  await expectNoHorizontalScroll()
  await shot(page, '15-photos')
  await page.getByRole('button', { name: 'Ouvrir Plage' }).click()
  await expect(page.getByRole('dialog', { name: 'Plage' }).getByRole('img', { name: 'Plage' })).toBeVisible()
  await shot(page, '16-visionneuse')
  await page.getByRole('dialog', { name: 'Plage' }).getByRole('button', { name: 'Fermer' }).click()
})

test('import et réglages', async () => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Camille')
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Importer des fichiers' }).first().click()])
  await chooser.setFiles([fixture('Romance.pdf'), fixture('Notes de voyage.txt')])
  const dialog = importDialog(page)
  await expect(dialog.getByText(/Déjà dans votre médiathèque/).first()).toBeVisible()
  await expectNoHorizontalScroll()
  await shot(page, '18-import')
  await dialog.getByRole('button', { name: 'Annuler' }).click()
  await page.goto('/parametres')
  await expect(page.getByRole('region', { name: 'Stockage Google Cloud' })).toBeVisible()
  await expectNoHorizontalScroll()
  await shot(page, '17-reglages', { fullPage: true })
  await expectNoCspViolation(page)
})
