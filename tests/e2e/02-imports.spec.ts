/**
 * Imports into every category: real file picker, several files at once,
 * detection of the real format, duplicates, subtitles sent with their video,
 * drag and drop, then the result on each page.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import {
  USERS,
  chooseFiles,
  confirmImport,
  currentUser,
  expectNoCspViolation,
  findMedia,
  fileSha256,
  fixture,
  importDialog,
  importFrom,
  newApp,
  shot,
  signIn,
  storedObjectSha256,
  waitForUploads,
} from './helpers'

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

test('films : import depuis la page Films, analyse et fiche', async () => {
  await page.goto('/films')
  await chooseFiles(page, () => page.getByRole('button', { name: 'Importer', exact: true }).first().click(), ['Le Voyage (2024).mp4'])
  const dialog = importDialog(page)
  await expect(dialog.getByRole('textbox', { name: 'Titre' })).toHaveValue('Le Voyage')
  await expect(dialog.getByRole('combobox', { name: 'Catégorie' })).toHaveValue('movie')
  await expect(dialog.getByText(/· MP4/)).toBeVisible()
  await shot(page, '10-import-analyse')
  await confirmImport(page, 1)
  await waitForUploads(page)

  await expect(page.getByRole('button', { name: 'Le Voyage', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Le Voyage', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Le Voyage', level: 1 })).toBeVisible()
  await expect(page.getByText(/^2024 · 1\smin · 720p$/)).toBeVisible()
  await expect(page.getByText('Le Voyage (2024).mp4')).toBeVisible()
  await shot(page, '11-fiche-film')

  // The stored object is byte-for-byte the original file.
  const media = await findMedia(uid, 'Le Voyage')
  expect(media.status).toBe('ready')
  expect(media.storagePath).toMatch(new RegExp(`^users/${uid}/movies/${media.id}/original\\.mp4$`))
  expect(await storedObjectSha256(media.storagePath)).toBe(await fileSha256(fixture('Le Voyage (2024).mp4')))
  // Thumbnail extracted in the browser and stored next to it.
  expect(media.thumbnailPath).toBe(`users/${uid}/thumbnails/${media.id}.webp`)
})

test('séries : épisodes regroupés automatiquement, sous-titres SRT convertis', async () => {
  await page.goto('/series')
  await chooseFiles(page, () => page.getByRole('button', { name: 'Importer', exact: true }).first().click(), [
    'Ma Série S01E01.mp4',
    'Ma Série S01E02.mp4',
    'Ma Série S01E01.fr.srt',
  ])
  const dialog = importDialog(page)
  await expect(dialog.getByRole('textbox', { name: 'Titre' })).toHaveCount(2)
  await expect(dialog.getByText('1 sous-titre')).toBeVisible()
  await expect(dialog.getByRole('textbox', { name: 'Série' }).first()).toHaveValue('Ma Série')
  await confirmImport(page, 2)
  await waitForUploads(page)

  await page.getByRole('link', { name: /Ma Série/ }).click()
  await expect(page.getByRole('heading', { name: 'Ma Série', level: 1 })).toBeVisible()
  await expect(page.getByText('1 saison · 2 épisodes')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Lire Épisode 1' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Lire Épisode 2' })).toBeVisible()
  await shot(page, '12-serie')

  const episode = await findMedia(uid, 'Épisode 1')
  const subtitles = (episode.tracks as { subtitles: Array<{ id: string; language: string }> }).subtitles
  expect(subtitles).toHaveLength(1)
  expect(subtitles[0].language).toBe('fr')
  expect(await storedObjectSha256(`users/${uid}/subtitles/${episode.id}/${subtitles[0].id}.vtt`)).not.toBeNull()
})

test('vidéos personnelles : WebM et MKV (avertissement de compatibilité)', async () => {
  await page.goto('/videos')
  await chooseFiles(page, () => page.getByRole('button', { name: 'Importer', exact: true }).first().click(), ['Vacances en famille.webm', 'Concert.mkv'])
  const dialog = importDialog(page)
  await expect(dialog.getByText(/conversion possible ensuite/)).toBeVisible()
  await confirmImport(page, 2)
  await waitForUploads(page)
  await expect(page.getByRole('button', { name: 'Vacances en famille', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Concert', exact: true })).toBeVisible()
  const concert = await findMedia(uid, 'Concert')
  expect((concert.tracks as { audio: unknown[] }).audio).toHaveLength(2)
})

test('musique : étiquettes, pochettes, albums et artistes', async () => {
  await importFrom(page, '/musique', ['01 - Aube.mp3', '02 - Zénith.mp3', '03 - Crépuscule.mp3'])
  await expect(page.getByText(/^3 morceaux · 1 album/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Écouter Aube' })).toBeVisible()
  await page.getByRole('radio', { name: 'Albums' }).click()
  await page.getByRole('link', { name: /Lumières/ }).click()
  await expect(page.getByRole('heading', { name: 'Lumières', level: 1 })).toBeVisible()
  await expect(page.getByText(/Les Testeurs · 2025 · 3 morceaux/)).toBeVisible()
  await shot(page, '13-album')
  const aube = await findMedia(uid, 'Aube')
  expect(aube.artist).toBe('Les Testeurs')
  expect(aube.trackNumber).toBe(1)
  expect(aube.thumbnailPath).toBeTruthy()
})

test('livres audio : chapitres lus dans le fichier M4B', async () => {
  await importFrom(page, '/livres-audio', ['Le Petit Livre.m4b'])
  await page.getByRole('button', { name: 'Le Petit Livre', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Le Petit Livre', level: 1 })).toBeVisible()
  const chapters = page.getByRole('region', { name: 'Chapitres' })
  await expect(chapters.getByRole('button')).toHaveCount(3)
  await expect(chapters.getByText('Chapitre 2')).toBeVisible()
  await expect(page.getByText(/Camille Testeur · lu par Alex Lecteur · 3\smin/)).toBeVisible()
  await shot(page, '14-livre-audio')
})

test('livres : EPUB et PDF avec couverture, titre et auteur', async () => {
  await importFrom(page, '/livres', ['Contes de la marée.epub', 'Guide du lecteur.pdf'])
  await expect(page.getByRole('button', { name: 'Contes de la marée', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Guide du lecteur', exact: true })).toBeVisible()
  const epub = await findMedia(uid, 'Contes de la marée')
  expect(epub.author).toBe('Camille Testeur')
  expect(epub.thumbnailPath).toBeTruthy()
  const pdf = await findMedia(uid, 'Guide du lecteur')
  expect(pdf.pageCount).toBe(6)
})

test('partitions : la bibliothèque de partitions reste disponible', async () => {
  await page.goto('/bibliotheque')
  await page.getByRole('button', { name: 'Importer', exact: true }).first().click()
  const dialog = importDialog(page)
  await chooseFiles(page, () => dialog.getByRole('button', { name: /parcourez vos fichiers/ }).click(), ['Romance.pdf'])
  await expect(dialog.getByRole('combobox', { name: 'Catégorie' })).toHaveValue('score')
  await confirmImport(page, 1)
  await waitForUploads(page)
  await expect(page.getByText('Romance').first()).toBeVisible()
  const score = await findMedia(uid, 'Romance')
  expect(score.kind).toBe('score')
  expect(score.storagePath).toContain(`/scores/${score.id}/`)
})

test('photos : date de prise de vue et appareil lus dans les données EXIF', async () => {
  await importFrom(page, '/photos', ['Plage.jpg', 'Montagne.jpg'])
  await expect(page.getByRole('heading', { name: 'février 2026' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'août 2025' })).toBeVisible()
  const photo = await findMedia(uid, 'Plage')
  expect(photo.camera).toBe('Fujifilm X100V')
  expect(photo.width).toBe(1600)
})

test('documents, format réel détecté et doublons', async () => {
  await importFrom(page, '/documents', ['Notes de voyage.txt'])
  await expect(page.getByRole('button', { name: 'Notes de voyage', exact: true })).toBeVisible()

  // A text file renamed “.mp4” is recognised by its content, not its name.
  await page.goto('/films')
  await chooseFiles(page, () => page.getByRole('button', { name: 'Importer', exact: true }).first().click(), ['faux-film.mp4'])
  const dialog = importDialog(page)
  await expect(dialog.getByText(/Contenu réel : Texte, et non MP4/)).toBeVisible()
  await expect(dialog.getByRole('combobox', { name: 'Catégorie' })).toHaveValue('document')
  await dialog.getByRole('button', { name: 'Retirer' }).click()

  // The same song again: flagged as a duplicate and left out by default.
  await chooseFiles(page, () => dialog.getByRole('button', { name: /parcourez vos fichiers/ }).click(), ['01 - Aube.mp3'])
  await expect(dialog.getByText('Déjà dans votre médiathèque : « Aube »')).toBeVisible()
  await expect(dialog.getByRole('switch', { name: 'Importer quand même' })).not.toBeChecked()
  await expect(dialog.getByText('Aucun fichier à importer')).toBeVisible()
  await shot(page, '15-doublon')
  await dialog.getByRole('button', { name: 'Annuler' }).click()
  await expect(dialog).toBeHidden()
})

test('glisser-déposer : un fichier déposé n’importe où dans la fenêtre', async () => {
  await page.goto('/documents')
  // The window listeners are attached once the library is displayed.
  await expect(page.getByRole('button', { name: 'Notes de voyage', exact: true })).toBeVisible()
  const transfer = await page.evaluateHandle(() => {
    const data = new DataTransfer()
    data.items.add(new File(['Liste de courses\n- pain\n- fromage\n'], 'Courses.txt', { type: 'text/plain' }))
    return data
  })
  await page.dispatchEvent('main', 'dragenter', { dataTransfer: transfer })
  await expect(page.getByText('Déposez vos fichiers')).toBeVisible()
  await page.dispatchEvent('main', 'drop', { dataTransfer: transfer })
  await confirmImport(page, 1)
  await waitForUploads(page)
  await expect(page.getByRole('button', { name: 'Courses', exact: true })).toBeVisible()
})

test('accueil : tout est rangé par catégorie', async () => {
  await page.goto('/')
  await expect(page.getByText(/^16 éléments/)).toBeVisible()
  await expect(page.getByRole('region', { name: 'Ajoutés récemment' })).toBeVisible()
  await shot(page, '16-accueil')
  await expectNoCspViolation(page)
})
