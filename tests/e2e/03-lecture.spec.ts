/**
 * Every player and reader on the emulators: films (streaming through a signed
 * URL, seeking, speed, resume), episodes (subtitles, next episode), music
 * (queue, mini player, Media Session, playlists), audiobooks (chapters,
 * speed, sleep timer, resume), EPUB and PDF readers, photos, text documents,
 * editing, favourites, original download and the conversion cost lock.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import {
  USERS,
  currentUser,
  ensureImported,
  ensureScore,
  expectNoCspViolation,
  fileSha256,
  findMedia,
  fixture,
  newApp,
  shot,
  showPlayerControls,
  signIn,
  sliderSeconds,
  videoState,
} from './helpers'

test.describe.configure({ mode: 'serial' })

let context: BrowserContext
let page: Page
let uid: string

test.beforeAll(async ({ browser }) => {
  ;({ context, page } = await newApp(browser))
  await signIn(page, USERS.owner)
  ;({ uid } = await currentUser(page))
  await ensureImported(page, uid, 'Le Voyage', '/films', ['Le Voyage (2024).mp4'])
  await ensureImported(page, uid, 'Épisode 1', '/series', ['Ma Série S01E01.mp4', 'Ma Série S01E02.mp4', 'Ma Série S01E01.fr.srt'])
  await ensureImported(page, uid, 'Vacances en famille', '/videos', ['Vacances en famille.webm', 'Concert.mkv'])
  await ensureImported(page, uid, 'Aube', '/musique', ['01 - Aube.mp3', '02 - Zénith.mp3', '03 - Crépuscule.mp3'])
  await ensureImported(page, uid, 'Le Petit Livre', '/livres-audio', ['Le Petit Livre.m4b'])
  await ensureImported(page, uid, 'Contes de la marée', '/livres', ['Contes de la marée.epub', 'Guide du lecteur.pdf'])
  await ensureImported(page, uid, 'Plage', '/photos', ['Plage.jpg', 'Montagne.jpg'])
  await ensureImported(page, uid, 'Notes de voyage', '/documents', ['Notes de voyage.txt'])
  await ensureScore(page, uid, 'Romance', 'Romance.pdf')
})
test.afterAll(async () => context.close())

async function openFilm(title: string) {
  await page.goto('/films')
  await page.getByRole('button', { name: title, exact: true }).click()
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible()
}

test('film : lecture en streaming, avance rapide, vitesse et reprise', async () => {
  await openFilm('Le Voyage')
  await page.getByRole('button', { name: 'Lire', exact: true }).click()
  await expect(page).toHaveURL(/\/lecture\//)
  await expect.poll(async () => (await videoState(page)).time, { timeout: 30_000 }).toBeGreaterThan(1)
  const playing = await videoState(page)
  expect(playing.paused).toBe(false)
  // Played straight from Cloud Storage through a short-lived URL (emulator form here).
  expect(playing.src).toMatch(/^http:\/\/127\.0\.0\.1:9199\/demo-portee\.appspot\.com\/users\/.+\/movies\/.+\/original\.mp4\?expires=\d+$/)

  // Keyboard: L = +10 s, flèche droite = +5 s.
  const before = (await videoState(page)).time
  await page.keyboard.press('l')
  await page.keyboard.press('ArrowRight')
  await expect.poll(async () => (await videoState(page)).time).toBeGreaterThan(before + 13)

  await showPlayerControls(page)
  await page.getByRole('button', { name: 'Vitesse de lecture' }).click()
  await page.getByRole('menuitem', { name: '1,5×' }).click()
  expect((await videoState(page)).rate).toBe(1.5)
  await showPlayerControls(page)
  await expect(page.getByRole('button', { name: 'Image dans l’image' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Plein écran' })).toBeVisible()
  await shot(page, '20-lecteur-video')

  // Pause: the position is saved at once, then offered on the film page.
  await page.keyboard.press('k')
  await expect.poll(async () => (await videoState(page)).paused).toBe(true)
  const stoppedAt = Math.floor((await videoState(page)).time)
  await expect.poll(async () => ((await findMedia(uid, 'Le Voyage')).progress as { position: number } | null)?.position ?? 0).toBeGreaterThanOrEqual(stoppedAt - 1)
  await page.goBack()
  await expect(page.getByRole('button', { name: 'Reprendre' })).toBeVisible()
  await page.getByRole('button', { name: 'Reprendre' }).click()
  await expect(page.getByText(/^Reprise à 0:\d\d$/)).toBeVisible()
  await expect.poll(async () => (await videoState(page)).time).toBeGreaterThanOrEqual(stoppedAt - 1)
  await page.keyboard.press('k')
  await expectNoCspViolation(page)
})

test('séries : sous-titres SRT affichés et passage à l’épisode suivant', async () => {
  await page.goto('/series')
  await page.getByRole('link', { name: /Ma Série/ }).click()
  await page.getByRole('button', { name: 'Lire Épisode 1' }).click()
  await expect.poll(async () => (await videoState(page)).time, { timeout: 30_000 }).toBeGreaterThan(0.6)
  // French subtitles (converted from SRT to WebVTT at import) are shown by default.
  await expect.poll(async () => (await videoState(page)).tracks).toEqual([{ label: 'Français', mode: 'showing', cues: 2 }])
  await showPlayerControls(page)
  await page.getByRole('button', { name: 'Sous-titres' }).click()
  await expect(page.getByRole('menuitem', { name: 'Français' })).toBeVisible()
  await shot(page, '21-episode-sous-titres')
  // Escape closes the menu and stays in the player.
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menuitem', { name: 'Français' })).toBeHidden()
  await expect(page).toHaveURL(/\/lecture\//)

  // End of the episode: the next one starts after the countdown (or at once).
  await page.locator('video').evaluate((video: HTMLVideoElement) => (video.currentTime = video.duration - 0.4))
  await expect(page.getByText(/^Épisode suivant dans \d+ s$/)).toBeVisible()
  await expect(page.getByText('Épisode 2')).toBeVisible()
  await page.getByRole('button', { name: 'Lire maintenant' }).click()
  const second = await findMedia(uid, 'Épisode 2')
  await expect(page).toHaveURL(new RegExp(`/lecture/${second.id}$`))
  await expect.poll(async () => (await videoState(page)).time, { timeout: 30_000 }).toBeGreaterThan(0.3)
  await page.keyboard.press('k')
  // The finished episode is marked as watched on the series page.
  await page.goto('/series')
  await page.getByRole('link', { name: /Ma Série/ }).click()
  await expect(page.getByText('Vu')).toBeVisible()
})

test('vidéos personnelles : WebM, et MKV lisible ou proposé à la conversion', async () => {
  await page.goto('/videos')
  await page.getByRole('button', { name: 'Vacances en famille', exact: true }).click()
  await expect.poll(async () => (await videoState(page)).time, { timeout: 30_000 }).toBeGreaterThan(0.5)
  await page.keyboard.press('k')

  await page.goto('/videos')
  await page.getByRole('button', { name: 'Concert', exact: true }).click()
  const outcome = await Promise.race([
    expect.poll(async () => (await videoState(page)).time, { timeout: 30_000 }).toBeGreaterThan(0.5).then(() => 'lecture', () => 'délai'),
    page.getByText('Ce navigateur ne sait pas lire ce format ou ce codec.').waitFor({ timeout: 30_000 }).then(() => 'conversion', () => 'délai'),
  ])
  expect(outcome).not.toBe('délai')
  if (outcome === 'conversion') await expect(page.getByRole('button', { name: /Convertir/ })).toBeVisible()
  test.info().annotations.push({ type: 'MKV (Chromium)', description: outcome })
  // Two audio tracks in the file: listed on the media.
  const concert = await findMedia(uid, 'Concert')
  expect((concert.tracks as { audio: Array<{ language: string }> }).audio.map((track) => track.language)).toEqual(['fr', 'en'])
})

test('musique : file d’attente, mini-lecteur, Media Session et lecture en arrière-plan', async () => {
  await page.goto('/musique')
  await page.getByRole('button', { name: 'Écouter', exact: true }).click()
  const opener = page.getByRole('button', { name: 'Ouvrir le lecteur' })
  await expect(opener).toContainText('Aube')
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await expect.poll(() => sliderSeconds(page, 'Position de lecture'), { timeout: 30_000 }).toBeGreaterThanOrEqual(2)
  expect(await page.evaluate(() => navigator.mediaSession.metadata?.title)).toBe('Aube')

  await page.getByRole('button', { name: 'Suivant', exact: true }).click()
  await expect(opener).toContainText('Zénith')
  await expect.poll(() => page.evaluate(() => navigator.mediaSession.metadata?.title)).toBe('Zénith')
  expect(await page.evaluate(() => navigator.mediaSession.metadata?.album)).toBe('Lumières')

  // Browsing elsewhere does not interrupt the music.
  await page.getByRole('link', { name: 'Livres', exact: true }).click()
  await expect(page).toHaveURL(/\/livres$/)
  const at = await sliderSeconds(page, 'Position de lecture')
  await expect.poll(() => sliderSeconds(page, 'Position de lecture')).toBeGreaterThan(at)

  await opener.click()
  const now = page.getByRole('dialog', { name: 'Lecture en cours' })
  await expect(now.getByRole('heading', { name: 'Zénith' })).toBeVisible()
  await now.getByRole('button', { name: 'Lecture aléatoire' }).click()
  await expect(now.getByRole('button', { name: 'Désactiver la lecture aléatoire' })).toBeVisible()
  await now.getByRole('button', { name: 'Répéter', exact: true }).click()
  await now.getByRole('button', { name: 'File d’attente' }).click()
  await expect(now.getByRole('complementary', { name: 'File d’attente' }).getByRole('listitem')).toHaveCount(3)
  await shot(page, '22-lecture-en-cours')
  await now.getByRole('button', { name: 'Réduire le lecteur' }).click()
  await page.getByRole('button', { name: 'Arrêter la lecture' }).click()
  await expect(opener).toBeHidden()
})

test('musique : playlists et favoris', async () => {
  await page.goto('/musique?vue=playlists')
  await page.getByRole('button', { name: 'Nouvelle playlist' }).click()
  await page.getByRole('dialog', { name: 'Nouvelle playlist' }).getByRole('textbox', { name: 'Nom' }).fill('Matin')
  await page.getByRole('button', { name: 'Créer' }).click()
  await expect(page.getByRole('heading', { name: 'Matin', level: 1 })).toBeVisible()
  await expect(page.getByText('Playlist vide')).toBeVisible()

  await page.goto('/musique')
  await page.getByRole('button', { name: 'Actions pour « Crépuscule »' }).click()
  await page.getByRole('menuitem', { name: 'Ajouter à une playlist' }).click()
  await page.getByRole('menuitem', { name: 'Matin' }).click()
  await expect(page.getByText('Ajouté à « Matin »')).toBeVisible()
  await page.getByRole('button', { name: 'Actions pour « Aube »' }).click()
  await page.getByRole('menuitem', { name: 'Ajouter aux favoris' }).click()

  await page.goto('/musique?vue=playlists')
  await expect(page.getByRole('link', { name: /Matin\s*1 morceau/ })).toBeVisible()
  await page.goto('/favoris')
  await expect(page.getByRole('region', { name: 'Musique' }).getByRole('button', { name: 'Aube', exact: true })).toBeVisible()
})

test('livre audio : chapitres, vitesse, minuteur de sommeil et reprise', async () => {
  await page.goto('/livres-audio')
  await page.getByRole('button', { name: 'Le Petit Livre', exact: true }).click()
  await page.getByRole('button', { name: 'Écouter', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Ouvrir le lecteur' }).filter({ hasText: 'Le Petit Livre' })).toBeVisible()
  await page.getByRole('button', { name: 'Ouvrir le lecteur', exact: true }).first().click()
  const now = page.getByRole('dialog', { name: 'Lecture en cours' })
  await expect(now.getByText('Livre audio', { exact: true })).toBeVisible()

  await now.getByRole('button', { name: 'Vitesse 1×. Changer la vitesse' }).click()
  await page.getByRole('menuitem', { name: '1,5×' }).click()
  await expect(now.getByRole('button', { name: 'Vitesse 1,5×. Changer la vitesse' })).toBeVisible()
  await now.getByRole('button', { name: 'Minuteur de sommeil' }).click()
  await page.getByRole('menuitem', { name: 'Dans 15 min' }).click()
  await expect(page.getByText('Arrêt dans 15 min')).toBeVisible()
  await expect(now.getByRole('button', { name: 'Minuteur de sommeil actif' })).toBeVisible()

  await now.getByRole('button', { name: 'Chapitres' }).click()
  await now.getByRole('complementary', { name: 'Chapitres' }).getByRole('button', { name: /Chapitre 2/ }).click()
  await expect.poll(() => sliderSeconds(page, 'Position de lecture')).toBeGreaterThanOrEqual(60)
  await expect(now.getByText(/Camille Testeur · Chapitre 2/)).toBeVisible()
  await now.getByRole('button', { name: 'Masquer les chapitres' }).click()
  await shot(page, '23-livre-audio-lecteur')
  await now.getByRole('button', { name: 'Pause', exact: true }).click()

  // Saved on pause, then resumed after a reload (same position and speed).
  await expect.poll(async () => ((await findMedia(uid, 'Le Petit Livre')).progress as { position: number } | null)?.position ?? 0).toBeGreaterThanOrEqual(60)
  const book = await findMedia(uid, 'Le Petit Livre')
  expect((book.preferences as { playbackRate: number }).playbackRate).toBe(1.5)
  await now.getByRole('button', { name: 'Réduire le lecteur' }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Reprendre' })).toBeVisible()
  await page.getByRole('button', { name: 'Reprendre' }).click()
  await expect.poll(() => sliderSeconds(page, 'Position de lecture')).toBeGreaterThanOrEqual(60)
  await page.getByRole('button', { name: 'Ouvrir le lecteur', exact: true }).first().click()
  await expect(page.getByRole('dialog', { name: 'Lecture en cours' }).getByRole('button', { name: 'Vitesse 1,5×. Changer la vitesse' })).toBeVisible()
  await page.getByRole('dialog', { name: 'Lecture en cours' }).getByRole('button', { name: 'Réduire le lecteur' }).click()
  await page.getByRole('button', { name: 'Arrêter la lecture' }).click()
})

test('EPUB : pages, sommaire, marque-page, taille du texte, thème sombre et reprise', async () => {
  await page.goto('/livres')
  await page.getByRole('button', { name: 'Contes de la marée', exact: true }).click()
  await expect(page).toHaveURL(/\/lire\//)
  const book = page.frameLocator('iframe[id^="epubjs-view"]').first()
  await expect(book.getByRole('heading', { name: 'Le phare' })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('Le phare', { exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Page suivante' }).click()

  await page.getByRole('button', { name: 'Table des matières' }).click()
  await page.getByRole('button', { name: 'La marée', exact: true }).click()
  await expect(book.getByRole('heading', { name: 'La marée' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Ajouter un marque-page' }).click()
  await expect(page.getByText('Marque-page ajouté')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retirer le marque-page' })).toBeVisible()

  await page.getByRole('button', { name: 'Affichage du texte' }).click()
  await page.getByRole('button', { name: 'Agrandir le texte' }).click()
  await expect(page.getByText('110 %', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Sombre' }).click()
  await page.keyboard.press('Escape')
  await shot(page, '24-epub-sombre')

  // Leaving the book saves the position (CFI); reopening goes back to it.
  await page.goBack()
  await expect.poll(async () => ((await findMedia(uid, 'Contes de la marée')).progress as { location?: string } | null)?.location ?? '').toContain('epubcfi')
  await page.getByRole('button', { name: 'Contes de la marée', exact: true }).click()
  await expect(page.frameLocator('iframe[id^="epubjs-view"]').first().getByRole('heading', { name: 'La marée' })).toBeVisible({ timeout: 30_000 })
  const saved = await findMedia(uid, 'Contes de la marée')
  expect((saved.bookmarks as unknown[]).length).toBe(1)
  // The book's own styles (served as blob: URLs by epub.js) are allowed by the CSP.
  await expectNoCspViolation(page)
})

test('PDF : livre feuilleté puis repris à la même page', async () => {
  await page.goto('/livres')
  await page.getByRole('button', { name: 'Guide du lecteur', exact: true }).click()
  await expect(page.getByRole('img', { name: 'Page 1 sur 6' })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Page suivante' }).click()
  await page.getByRole('button', { name: 'Page suivante' }).click()
  await expect(page.getByRole('button', { name: /^Page 3 sur 6\./ })).toBeVisible()
  await shot(page, '25-pdf')
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Livres', level: 1 })).toBeVisible()
  await page.getByRole('button', { name: 'Guide du lecteur', exact: true }).click()
  await expect(page.getByRole('button', { name: /^Page 3 sur 6\./ })).toBeVisible({ timeout: 30_000 })
})

test('partitions : le lecteur de partitions fonctionne avec le stockage Google Cloud', async () => {
  await page.goto('/bibliotheque')
  await page.getByText('Romance').first().click()
  await expect(page).toHaveURL(/\/partition\//)
  await expect(page.getByRole('img', { name: 'Page 1 sur 2' })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Lancer le défilement automatique' })).toBeVisible()
  await shot(page, '26-partition')
})

test('photos : visionneuse, informations EXIF et navigation au clavier', async () => {
  await page.goto('/photos')
  await page.getByRole('button', { name: 'Ouvrir Plage' }).click()
  const viewer = page.getByRole('dialog', { name: 'Plage' })
  await expect(viewer.getByRole('img', { name: 'Plage' })).toHaveAttribute('src', /^blob:/)
  await viewer.getByRole('button', { name: 'Informations' }).click()
  await expect(viewer.getByText('Fujifilm X100V')).toBeVisible()
  await expect(viewer.getByText('1600 × 1067')).toBeVisible()
  await shot(page, '27-photo')
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('dialog', { name: 'Montagne' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('documents : texte affiché dans l’application', async () => {
  await page.goto('/documents')
  await page.getByRole('button', { name: 'Notes de voyage', exact: true }).click()
  await expect(page.getByText(/Réserver le train/)).toBeVisible()
})

test('modifier, favoris, « À regarder », recherche', async () => {
  await openFilm('Le Voyage')
  await page.getByRole('button', { name: 'Modifier les informations' }).click()
  const dialog = page.getByRole('dialog', { name: 'Modifier les informations' })
  await dialog.getByRole('textbox', { name: 'Titre' }).fill('Le Grand Voyage')
  await dialog.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('heading', { name: 'Le Grand Voyage', level: 1 })).toBeVisible()
  await expect.poll(async () => (await findMedia(uid, 'Le Grand Voyage')).title).toBe('Le Grand Voyage')

  await page.getByRole('button', { name: 'Ajouter aux favoris' }).click()
  await expect(page.getByRole('button', { name: 'Retirer des favoris' })).toBeVisible()
  await page.getByRole('button', { name: 'À regarder' }).click()
  await expect(page.getByRole('button', { name: 'Dans « À regarder »' })).toBeVisible()

  await page.goto('/recherche?q=grand voyage')
  await expect(page.getByRole('region', { name: 'Films · 1' }).getByRole('button', { name: 'Le Grand Voyage', exact: true })).toBeVisible()
  await page.goto('/favoris')
  await expect(page.getByRole('region', { name: 'Films' }).getByRole('button', { name: 'Le Grand Voyage', exact: true })).toBeVisible()

  // Back to the original title for the following scenarios.
  await openFilm('Le Grand Voyage')
  await page.getByRole('button', { name: 'Modifier les informations' }).click()
  await page.getByRole('dialog', { name: 'Modifier les informations' }).getByRole('textbox', { name: 'Titre' }).fill('Le Voyage')
  await page.getByRole('dialog', { name: 'Modifier les informations' }).getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('heading', { name: 'Le Voyage', level: 1 })).toBeVisible()
})

test('télécharger l’original : URL signée temporaire, fichier identique', async () => {
  await openFilm('Le Voyage')
  let signedUrl = ''
  await page.route(/127\.0\.0\.1:9199\/demo-portee\.appspot\.com\//, async (route) => {
    signedUrl = route.request().url()
    // Production URLs carry “Content-Disposition: attachment”; the emulator's do not, so the
    // navigation is stopped here and the bytes are checked below.
    await route.fulfill({ status: 204 })
  })
  await page.getByRole('button', { name: 'Télécharger l’original' }).click()
  await expect.poll(() => signedUrl).not.toBe('')
  await page.unroute(/127\.0\.0\.1:9199\/demo-portee\.appspot\.com\//)
  expect(signedUrl).toMatch(/\/original\.mp4\?expires=\d+$/)
  const expires = Number(new URL(signedUrl).searchParams.get('expires'))
  // Download links live 10 minutes.
  expect(expires - Date.now()).toBeGreaterThan(9 * 60_000)
  expect(expires - Date.now()).toBeLessThanOrEqual(10 * 60_000)
  const response = await fetch(signedUrl)
  const { createHash } = await import('node:crypto')
  expect(createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex')).toBe(await fileSha256(fixture('Le Voyage (2024).mp4')))
  await expect(page.getByRole('heading', { name: 'Le Voyage', level: 1 })).toBeVisible()
})

test('conversion vidéo : estimation affichée, désactivée tant que le coût n’est pas autorisé', async () => {
  await ensureImported(page, uid, 'Archive', '/films', ['Archive (1999).mkv'])
  await openFilm('Archive')
  await expect(page.getByText(/n’est pas lisible par tous les navigateurs/)).toBeVisible()
  await page.getByRole('button', { name: 'Convertir…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Convertir pour tous les navigateurs' })
  await expect(dialog.getByText('Coût estimé')).toBeVisible()
  await expect(dialog.getByText('Les conversions sont désactivées sur cette installation.', { exact: false })).toBeVisible()
  await expect(dialog.getByRole('button', { name: /^Convertir pour/ })).toBeDisabled()
  await expect(dialog.getByText('europe-west1')).toBeVisible()
  await shot(page, '28-conversion-verrouillee')
  await dialog.getByRole('button', { name: 'Annuler' }).click()
  const archive = await findMedia(uid, 'Archive')
  expect(archive.conversion ?? null).toBeNull()
})
