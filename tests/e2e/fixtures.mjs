/**
 * Generates the media used by the end-to-end tests (not committed: a few
 * hundred megabytes). Needs ffmpeg (FFMPEG=/path/to/ffmpeg or on the PATH).
 *
 *   node tests/e2e/fixtures.mjs [--force]
 *
 * Everything is synthetic (test patterns, tones, generated text): no
 * copyrighted material.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'

export const FIXTURES = join(process.cwd(), 'test-results', 'fixtures')
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg'
const force = process.argv.includes('--force')
/** Size of the large video (MiB): enough to need many 8 MiB upload chunks. */
const LARGE_MIB = Number(process.env.E2E_LARGE_MIB ?? 600)

function ffmpeg(args, output) {
  if (!force && existsSync(output)) return
  execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args, output], { stdio: 'inherit' })
}

function write(name, data) {
  const path = join(FIXTURES, name)
  if (force || !existsSync(path)) writeFileSync(path, data)
  return path
}

// ── EXIF (Make, Model, DateTimeOriginal) for the photos ───────────────────

function ascii(value) {
  return Buffer.from(`${value}\0`, 'latin1')
}

/** Inserts a minimal EXIF APP1 segment right after the JPEG SOI marker. */
function withExif(jpeg, { make, model, taken }) {
  const entries0 = [
    [0x010f, ascii(make)],
    [0x0110, ascii(model)],
  ]
  const ifd0Size = 2 + (entries0.length + 1) * 12 + 4
  let dataOffset = 8 + ifd0Size
  const data0 = []
  const ifd0 = Buffer.alloc(ifd0Size)
  ifd0.writeUInt16LE(entries0.length + 1, 0)
  entries0.forEach(([tag, value], index) => {
    const at = 2 + index * 12
    ifd0.writeUInt16LE(tag, at)
    ifd0.writeUInt16LE(2, at + 2)
    ifd0.writeUInt32LE(value.length, at + 4)
    ifd0.writeUInt32LE(dataOffset, at + 8)
    data0.push(value)
    dataOffset += value.length + (value.length % 2)
    if (value.length % 2) data0.push(Buffer.alloc(1))
  })
  const exifIfdOffset = dataOffset
  const pointer = 2 + entries0.length * 12
  ifd0.writeUInt16LE(0x8769, pointer)
  ifd0.writeUInt16LE(4, pointer + 2)
  ifd0.writeUInt32LE(1, pointer + 4)
  ifd0.writeUInt32LE(exifIfdOffset, pointer + 8)

  const date = ascii(taken)
  const exifIfd = Buffer.alloc(2 + 12 + 4)
  exifIfd.writeUInt16LE(1, 0)
  exifIfd.writeUInt16LE(0x9003, 2)
  exifIfd.writeUInt16LE(2, 4)
  exifIfd.writeUInt32LE(date.length, 6)
  exifIfd.writeUInt32LE(exifIfdOffset + exifIfd.length, 10)

  const tiff = Buffer.concat([Buffer.from('II*\0', 'latin1'), Buffer.from([8, 0, 0, 0]), ifd0, ...data0, exifIfd, date])
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff])
  const header = Buffer.from([0xff, 0xe1, 0, 0])
  header.writeUInt16BE(payload.length + 2, 2)
  return Buffer.concat([jpeg.subarray(0, 2), header, payload, jpeg.subarray(2)])
}

// ── PDF (text pages, or staves for a score) ───────────────────────────────

function pdf({ title, author, pages }) {
  const objects = []
  const add = (body) => objects.push(body) && objects.length
  const catalog = add('')
  const pagesId = add('')
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  const kids = []
  for (const content of pages) {
    const stream = add(`<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`)
    kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Contents ${stream} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`))
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map((id) => `${id} 0 R`).join(' ')}] /Count ${kids.length} >>`
  const info = add(`<< /Title (${title}) /Author (${author}) /Producer (Portee e2e) >>`)
  let out = '%PDF-1.4\n'
  const offsets = []
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(out, 'latin1'))
    out += `${index + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = Buffer.byteLength(out, 'latin1')
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}

const textPage = (heading, lines) =>
  `BT /F1 26 Tf 72 760 Td (${heading}) Tj ET\n` + lines.map((line, index) => `BT /F1 12 Tf 72 ${720 - index * 18} Td (${line}) Tj ET`).join('\n')

function staffPage(number, title = 'Romance') {
  const parts = [`BT /F1 20 Tf 72 790 Td (${title} - page ${number}) Tj ET`, '0.6 w']
  for (let staff = 0; staff < 9; staff++) {
    const top = 740 - staff * 80
    for (let line = 0; line < 5; line++) parts.push(`60 ${top - line * 8} m 535 ${top - line * 8} l S`)
    for (let note = 0; note < 12; note++) {
      const x = 90 + note * 37
      const y = top - 4 * ((note * 3 + staff) % 9)
      parts.push(`${x} ${y} m ${x + 7} ${y + 3} l ${x + 7} ${y - 3} l h f`, `${x + 7} ${y} m ${x + 7} ${y + 26} l S`)
    }
  }
  return parts.join('\n')
}

// ── EPUB 3 ────────────────────────────────────────────────────────────────

function epub(cover) {
  const paragraph =
    'Il était une fois, dans une ville au bord de la mer, une bibliothèque où chaque livre attendait patiemment son lecteur. ' +
    'Les pages tournaient au rythme des marées, et les histoires se répondaient d’une étagère à l’autre. '
  const chapters = ['Le phare', 'La marée', 'Le retour'].map((title, index) => ({
    id: `ch${index + 1}`,
    title,
    body: Array.from({ length: 28 }, (_, line) => `<p>${line === 0 ? `<strong>${title}.</strong> ` : ''}${paragraph}</p>`).join('\n'),
  }))
  const xhtml = (title, body) =>
    `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="fr" xml:lang="fr"><head><title>${title}</title><link rel="stylesheet" href="style.css"/></head><body>${body}</body></html>`
  return zipSync(
    {
      mimetype: [strToU8('application/epub+zip'), { level: 0 }],
      'META-INF/container.xml': strToU8(
        '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
      ),
      'OEBPS/content.opf': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="fr">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:uuid:5d1c0f3e-portee-e2e</dc:identifier>
    <dc:title>Contes de la marée</dc:title>
    <dc:creator>Camille Testeur</dc:creator>
    <dc:language>fr</dc:language>
    <dc:date>2021-05-01</dc:date>
    <dc:description>Trois contes courts pour vérifier la lecture des EPUB.</dc:description>
    <meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="css" href="style.css" media-type="text/css"/>
    <item id="cover" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>
    ${chapters.map((chapter) => `<item id="${chapter.id}" href="${chapter.id}.xhtml" media-type="application/xhtml+xml"/>`).join('\n    ')}
  </manifest>
  <spine>${chapters.map((chapter) => `<itemref idref="${chapter.id}"/>`).join('')}</spine>
</package>`),
      'OEBPS/nav.xhtml': strToU8(
        xhtml(
          'Sommaire',
          `<nav epub:type="toc" id="toc"><h1>Sommaire</h1><ol>${chapters.map((chapter) => `<li><a href="${chapter.id}.xhtml">${chapter.title}</a></li>`).join('')}</ol></nav>`,
        ),
      ),
      'OEBPS/style.css': strToU8('body { font-family: serif; } p { text-indent: 1.2em; margin: 0 0 .6em; }'),
      'OEBPS/cover.jpg': [new Uint8Array(cover), { level: 0 }],
      ...Object.fromEntries(chapters.map((chapter) => [`OEBPS/${chapter.id}.xhtml`, strToU8(xhtml(chapter.title, `<h1>${chapter.title}</h1>${chapter.body}`))])),
    },
    { level: 6 },
  )
}

// ── Generation ────────────────────────────────────────────────────────────

export function generateFixtures() {
  mkdirSync(FIXTURES, { recursive: true })
  const out = (name) => join(FIXTURES, name)
  const pattern = (size, rate, seconds) => ['-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=${rate}:duration=${seconds}`]
  const tone = (frequency, seconds) => ['-f', 'lavfi', '-i', `sine=frequency=${frequency}:sample_rate=44100:duration=${seconds}`]
  const h264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', '-shortest']

  // Cover art and photos.
  ffmpeg([...pattern('600x600', 1, 1), '-frames:v', '1', '-q:v', '3'], out('cover.jpg'))
  ffmpeg(['-f', 'lavfi', '-i', 'mandelbrot=size=1600x1067:rate=1', '-frames:v', '1', '-q:v', '3'], out('raw-plage.jpg'))
  ffmpeg(['-f', 'lavfi', '-i', 'cellauto=size=1600x1067:rate=1:rule=110', '-frames:v', '1', '-q:v', '3'], out('raw-montagne.jpg'))
  write('Plage.jpg', withExif(readFileSync(out('raw-plage.jpg')), { make: 'Fujifilm', model: 'X100V', taken: '2025:08:14 18:42:10' }))
  write('Montagne.jpg', withExif(readFileSync(out('raw-montagne.jpg')), { make: 'Canon', model: 'EOS R6', taken: '2026:02:03 09:15:00' }))

  // Videos.
  ffmpeg([...pattern('1280x720', 25, 60), ...tone(440, 60), ...h264, '-metadata', 'title=Le Voyage'], out('Le Voyage (2024).mp4'))
  ffmpeg([...pattern('960x540', 25, 8), ...tone(523, 8), ...h264], out('Ma Série S01E01.mp4'))
  ffmpeg([...pattern('960x540', 25, 8), ...tone(587, 8), ...h264], out('Ma Série S01E02.mp4'))
  write('Ma Série S01E01.fr.srt', '1\n00:00:00,500 --> 00:00:04,000\nBonjour et bienvenue.\n\n2\n00:00:04,500 --> 00:00:07,500\nDeuxième réplique.\n')
  ffmpeg([...pattern('640x360', 25, 10), ...tone(330, 10), '-c:v', 'libvpx-vp9', '-b:v', '600k', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus', '-shortest'], out('Vacances en famille.webm'))
  ffmpeg(
    [...pattern('640x360', 25, 10), ...tone(392, 10), ...tone(660, 10), '-map', '0:v', '-map', '1:a', '-map', '2:a', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-metadata:s:a:0', 'language=fra', '-metadata:s:a:1', 'language=eng', '-shortest'],
    out('Concert.mkv'),
  )
  // A film in a container that not every browser reads: the conversion offer (and its cost lock).
  ffmpeg([...pattern('640x360', 25, 6), ...tone(262, 6), '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest'], out('Archive (1999).mkv'))
  // Large film: constant bit rate so the size is predictable (≈ LARGE_MIB).
  const seconds = 120
  const kbps = Math.round((LARGE_MIB * 8 * 1024 * 1024) / seconds / 1000)
  ffmpeg(
    [...pattern('1920x1080', 25, seconds), ...tone(220, seconds), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-b:v', `${kbps}k`, '-minrate', `${kbps}k`, '-maxrate', `${kbps}k`, '-bufsize', `${kbps * 2}k`, '-x264-params', 'nal-hrd=cbr:force-cfr=1', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-shortest'],
    out('Grand Film (2026).mp4'),
  )

  // Music: one album, three tracks with tags and cover art.
  const tracks = [
    ['01 - Aube.mp3', 'Aube', 1, 392],
    ['02 - Zénith.mp3', 'Zénith', 2, 494],
    ['03 - Crépuscule.mp3', 'Crépuscule', 3, 587],
  ]
  for (const [name, title, number, frequency] of tracks) {
    ffmpeg(
      [...tone(frequency, 20), '-i', out('cover.jpg'), '-map', '0:a', '-map', '1:v', '-c:a', 'libmp3lame', '-b:a', '128k', '-c:v', 'mjpeg', '-id3v2_version', '3', '-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)', '-metadata', `title=${title}`, '-metadata', 'artist=Les Testeurs', '-metadata', 'album=Lumières', '-metadata', `track=${number}/3`, '-metadata', 'date=2025', '-metadata', 'genre=Électro'],
      out(name),
    )
  }

  // Audiobook: M4B with three chapters.
  const chapters = ';FFMETADATA1\ntitle=Le Petit Livre\nartist=Camille Testeur\ncomposer=Alex Lecteur\n' +
    [0, 60, 120].map((start, index) => `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${start * 1000}\nEND=${(start + 60) * 1000}\ntitle=Chapitre ${index + 1}\n`).join('')
  write('chapters.txt', chapters)
  ffmpeg([...tone(300, 180), '-i', out('chapters.txt'), '-map', '0:a', '-map_metadata', '1', '-map_chapters', '1', '-c:a', 'aac', '-b:a', '64k', '-f', 'mp4'], out('Le Petit Livre.m4b'))

  // Books, score and documents.
  write('Contes de la marée.epub', epub(readFileSync(out('cover.jpg'))))
  write(
    'Guide du lecteur.pdf',
    pdf({
      title: 'Guide du lecteur',
      author: 'Portee',
      pages: Array.from({ length: 6 }, (_, page) => textPage(`Chapitre ${page + 1}`, Array.from({ length: 30 }, (__, line) => `Ligne ${line + 1} de la page ${page + 1} : texte de test pour la lecture des PDF.`))),
    }),
  )
  write('Romance.pdf', pdf({ title: 'Romance', author: 'Anonyme', pages: [staffPage(1), staffPage(2)] }))
  // Scores of the local edition (IndexedDB and backup ZIP) migrated to the cloud.
  write('Nocturne.pdf', pdf({ title: 'Nocturne', author: 'Chopin', pages: [staffPage(1, 'Nocturne')] }))
  write('Prelude.pdf', pdf({ title: 'Prelude', author: 'Bach', pages: [staffPage(1, 'Prelude'), staffPage(2, 'Prelude')] }))
  write('Notes de voyage.txt', 'Notes de voyage\n\n- Réserver le train\n- Imprimer les billets\n- Prendre le carnet de croquis\n')
  write('faux-film.mp4', 'Ceci est un fichier texte renommé en .mp4 : il doit être refusé.\n')

  return FIXTURES
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = generateFixtures()
  const large = join(dir, 'Grand Film (2026).mp4')
  console.log(`Fichiers de test générés dans ${dir} (grand film : ${(statSync(large).size / 1048576).toFixed(0)} Mio).`)
}
