// Copies the modules shared with the web application (formats, media kinds)
// into functions/src/shared, so both sides validate files with the same code.
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const source = join(here, '..', '..', 'src', 'shared')
const target = join(here, '..', 'src', 'shared')

mkdirSync(target, { recursive: true })
for (const file of readdirSync(source)) {
  if (file.endsWith('.ts')) copyFileSync(join(source, file), join(target, file))
}
