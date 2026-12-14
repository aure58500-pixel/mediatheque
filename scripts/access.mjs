#!/usr/bin/env node
/**
 * Liste des comptes autorisés à ouvrir la médiathèque (Firestore config/access).
 *
 *   npm run access -- list   --project <id>
 *   npm run access -- allow  <email> --project <id>
 *   npm run access -- revoke <email> --project <id>
 *
 * Utilise le compte Google connecté à gcloud (gcloud auth login), propriétaire
 * du projet : aucune clé de compte de service. Avec FIRESTORE_EMULATOR_HOST
 * (et FIREBASE_AUTH_EMULATOR_HOST), agit sur les émulateurs.
 *
 * « revoke » retire l’e-mail de la liste, supprime l’autorisation du compte et
 * révoque ses sessions : l’accès cesse au plus tard quand son jeton d’une heure
 * expire (immédiatement pour toute nouvelle connexion).
 */
import { execFileSync } from 'node:child_process'

const args = process.argv.slice(2)
const option = (name) => {
  const index = args.indexOf(name)
  return index >= 0 ? args.splice(index, 2)[1] : undefined
}
const project = option('--project') ?? process.env.PROJECT_ID ?? process.env.GCLOUD_PROJECT
const [command, rawEmail] = args
const email = rawEmail?.trim().toLowerCase()

function usage(message) {
  if (message) console.error(`Erreur : ${message}`)
  console.error('Usage : npm run access -- list|allow <email>|revoke <email> --project <id>')
  process.exit(1)
}
if (!project) usage('projet manquant (--project <id>).')
if (!['list', 'allow', 'revoke'].includes(command)) usage()
if (command !== 'list' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email ?? '')) usage('adresse e-mail invalide.')

const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST
const firestore = firestoreHost ? `http://${firestoreHost}` : 'https://firestore.googleapis.com'
const identity = authHost ? `http://${authHost}/identitytoolkit.googleapis.com` : 'https://identitytoolkit.googleapis.com'

function headers() {
  if (firestoreHost) return { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }
  const token = execFileSync('gcloud', ['auth', 'print-access-token'], { encoding: 'utf8' }).trim()
  return { Authorization: `Bearer ${token}`, 'x-goog-user-project': project, 'Content-Type': 'application/json' }
}

async function request(url, init = {}) {
  const response = await fetch(url, { ...init, headers: headers() })
  const body = await response.json().catch(() => ({}))
  if (!response.ok && response.status !== 404) throw new Error(`${response.status} ${body.error?.message ?? response.statusText}`)
  return { status: response.status, body }
}

const documentUrl = `${firestore}/v1/projects/${project}/databases/(default)/documents/config/access`

async function readEmails() {
  const { status, body } = await request(documentUrl)
  if (status === 404) return []
  return (body.fields?.emails?.arrayValue?.values ?? []).map((value) => value.stringValue).filter(Boolean)
}

async function writeEmails(emails) {
  const values = [...new Set(emails)].sort().map((stringValue) => ({ stringValue }))
  await request(`${documentUrl}?updateMask.fieldPaths=emails&updateMask.fieldPaths=updatedAt`, {
    method: 'PATCH',
    body: JSON.stringify({ fields: { emails: { arrayValue: { values } }, updatedAt: { timestampValue: new Date().toISOString() } } }),
  })
}

/** Removes the access claim and invalidates the account's sessions. */
async function withdraw(address) {
  const { body } = await request(`${identity}/v1/projects/${project}/accounts:lookup`, { method: 'POST', body: JSON.stringify({ email: [address] }) })
  const user = body.users?.[0]
  if (!user) return false
  const claims = JSON.parse(user.customAttributes || '{}')
  delete claims.portee
  await request(`${identity}/v1/projects/${project}/accounts:update`, {
    method: 'POST',
    body: JSON.stringify({ localId: user.localId, customAttributes: JSON.stringify(claims), validSince: String(Math.floor(Date.now() / 1000)) }),
  })
  return true
}

try {
  const emails = await readEmails()
  if (command === 'list') {
    console.log(emails.length ? emails.join('\n') : '(aucun compte autorisé)')
  } else if (command === 'allow') {
    if (emails.includes(email)) console.log(`${email} est déjà autorisé.`)
    else {
      await writeEmails([...emails, email])
      console.log(`${email} peut maintenant se connecter à la médiathèque (${project}).`)
    }
  } else {
    await writeEmails(emails.filter((entry) => entry !== email))
    const known = await withdraw(email)
    console.log(`${email} n’est plus autorisé${known ? ' ; ses sessions sont révoquées' : ''}.`)
  }
} catch (error) {
  console.error(`Échec : ${error.message}`)
  process.exit(1)
}
