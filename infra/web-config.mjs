#!/usr/bin/env node
/**
 * Writes .env.production.local with the Firebase web configuration of a
 * project (read with `firebase apps:sdkconfig`), so that `vite build` produces
 * the cloud edition. These values identify the project; they are not secrets
 * (access is enforced by Authentication and the security rules), but the file
 * stays out of Git (*.local).
 *
 *   node infra/web-config.mjs <project-id>
 */
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const project = process.argv[2]
if (!project) {
  console.error('Usage : node infra/web-config.mjs <project-id>')
  process.exit(1)
}

const firebase = (...args) => execFileSync('npx', ['--yes', 'firebase-tools@15', ...args, '--project', project, '--json'], { encoding: 'utf8' })
const apps = JSON.parse(firebase('apps:list', 'WEB')).result ?? []
const app = apps.find((entry) => entry.displayName === 'Portée') ?? apps[0]
if (!app) {
  console.error(`Aucune application web Firebase dans ${project} : lancez d’abord infra/setup-gcp.sh.`)
  process.exit(1)
}
const config = JSON.parse(firebase('apps:sdkconfig', 'WEB', app.appId)).result?.sdkConfig ?? {}
for (const key of ['apiKey', 'projectId', 'appId', 'storageBucket']) {
  if (!config[key]) {
    console.error(`Configuration web incomplète (${key} absent).`)
    process.exit(1)
  }
}

// Sign-in pages served by the site itself (/__/auth/handler on Firebase Hosting): works
// on browsers that block third-party storage (Safari, iOS) — see docs/DEPLOIEMENT.md.
const lines = [
  '# Généré par infra/web-config.mjs — configuration web Firebase (non secrète), hors Git.',
  `VITE_FIREBASE_API_KEY=${config.apiKey}`,
  `VITE_FIREBASE_PROJECT_ID=${config.projectId}`,
  `VITE_FIREBASE_AUTH_DOMAIN=${process.env.AUTH_DOMAIN ?? `${config.projectId}.web.app`}`,
  `VITE_FIREBASE_STORAGE_BUCKET=${config.storageBucket}`,
  `VITE_FIREBASE_APP_ID=${config.appId}`,
  config.messagingSenderId ? `VITE_FIREBASE_MESSAGING_SENDER_ID=${config.messagingSenderId}` : '',
  'VITE_FUNCTIONS_REGION=europe-west9',
].filter(Boolean)
writeFileSync('.env.production.local', `${lines.join('\n')}\n`)
console.log(`.env.production.local écrit pour ${config.projectId} (bucket ${config.storageBucket}).`)
