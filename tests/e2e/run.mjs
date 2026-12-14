/**
 * End-to-end tests of the cloud edition, entirely on the Firebase emulators
 * (project demo-portee: no real Google Cloud resource is ever contacted).
 *
 *   npm run test:e2e            (FFMPEG=/path/to/ffmpeg if ffmpeg is not on the PATH)
 *
 * 1. generates the test media (tests/e2e/fixtures.mjs);
 * 2. builds the application in emulator mode;
 * 3. writes firebase.e2e.json: the production Hosting configuration (same
 *    rewrites and security headers) serving that build, with the emulator
 *    addresses added to the Content Security Policy;
 * 4. starts Auth, Firestore, Storage, Functions and Hosting emulators and runs
 *    Playwright against them (tests/e2e/*.spec.ts).
 */
import { execSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { generateFixtures } from './fixtures.mjs'

const run = (command, env = {}) => execSync(command, { stdio: 'inherit', env: { ...process.env, ...env } })

generateFixtures()
run('npx vite build --mode emulator --outDir test-results/e2e-dist --emptyOutDir')
// Local edition (no Firebase configuration, like GitHub Pages): source of the backup migrated to the cloud.
run('npx vite build --mode e2e-local --outDir test-results/local-dist --emptyOutDir')
run('npm --prefix functions run build')

const EMULATORS = ['http://127.0.0.1:9099', 'http://127.0.0.1:8085', 'http://127.0.0.1:5001', 'http://127.0.0.1:9199']
const config = JSON.parse(readFileSync('firebase.json', 'utf8'))
config.hosting.public = 'test-results/e2e-dist'
for (const rule of config.hosting.headers) {
  for (const header of rule.headers) {
    if (header.key !== 'Content-Security-Policy') continue
    header.value = header.value
      .split(';')
      .map((directive) => directive.trim())
      // Plain HTTP on 127.0.0.1: upgrading requests to HTTPS would break the emulators.
      .filter((directive) => directive && directive !== 'upgrade-insecure-requests')
      .map((directive) => {
        const name = directive.split(' ')[0]
        if (name === 'connect-src') return `${directive} ${EMULATORS.join(' ')}`
        if (name === 'media-src' || name === 'img-src') return `${directive} http://127.0.0.1:9199`
        if (name === 'frame-src') return `${directive} http://127.0.0.1:9099`
        return directive
      })
      .join('; ')
  }
}
writeFileSync('firebase.e2e.json', `${JSON.stringify(config, null, 2)}\n`)

const extra = process.argv.slice(2).map((arg) => JSON.stringify(arg)).join(' ')
run(
  `npx firebase emulators:exec --config firebase.e2e.json --project demo-portee --only auth,firestore,storage,functions,hosting ${JSON.stringify(`npx playwright test ${extra}`)}`,
)
