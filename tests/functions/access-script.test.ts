/**
 * scripts/access.mjs (owner's allow list) against the emulators: allow, list,
 * revoke — the revoked account loses its access claim and its sessions.
 */
import { execFileSync } from 'node:child_process'
import { afterAll, describe, expect, it } from 'vitest'
import { PROJECT_ID } from '../helpers'

const FIRESTORE = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8085'
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099'
const admin = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }
const accessUrl = `http://${FIRESTORE}/v1/projects/${PROJECT_ID}/databases/(default)/documents/config/access`

const access = (...args: string[]) =>
  execFileSync('node', ['scripts/access.mjs', ...args, '--project', PROJECT_ID], {
    encoding: 'utf8',
    env: { ...process.env, FIRESTORE_EMULATOR_HOST: FIRESTORE, FIREBASE_AUTH_EMULATOR_HOST: AUTH },
  }).trim()

async function storedEmails(): Promise<string[]> {
  const response = await fetch(accessUrl, { headers: admin })
  if (response.status === 404) return []
  const body = (await response.json()) as { fields?: { emails?: { arrayValue?: { values?: Array<{ stringValue: string }> } } } }
  return (body.fields?.emails?.arrayValue?.values ?? []).map((value) => value.stringValue)
}

const identity = (path: string, body: unknown) =>
  fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/${path}`, { method: 'POST', headers: admin, body: JSON.stringify(body) }).then(
    (response) => response.json() as Promise<Record<string, unknown>>,
  )

describe('scripts/access.mjs', () => {
  let previous: string[] = []

  afterAll(async () => {
    // Leave the allow list as the other suites expect it.
    await fetch(`${accessUrl}?updateMask.fieldPaths=emails`, {
      method: 'PATCH',
      headers: admin,
      body: JSON.stringify({ fields: { emails: { arrayValue: { values: previous.map((stringValue) => ({ stringValue })) } } } }),
    })
  })

  it('adds an email once, in lower case, and lists it', async () => {
    previous = await storedEmails()
    expect(access('allow', 'Script.Test@Example.com')).toContain('script.test@example.com peut maintenant se connecter')
    expect(access('allow', 'script.test@example.com')).toContain('déjà autorisé')
    expect((await storedEmails()).filter((email) => email === 'script.test@example.com')).toHaveLength(1)
    expect(access('list')).toContain('script.test@example.com')
  })

  it('revokes: removed from the list, claim withdrawn, sessions invalidated', async () => {
    const created = await identity('accounts', { email: 'script.test@example.com', password: 'motdepasse-de-test', emailVerified: true })
    const localId = created.localId as string
    await identity('accounts:update', { localId, customAttributes: JSON.stringify({ portee: true, other: 1 }) })

    expect(access('revoke', 'script.test@example.com')).toContain('ses sessions sont révoquées')
    expect(await storedEmails()).not.toContain('script.test@example.com')
    const { users } = (await identity('accounts:lookup', { localId: [localId] })) as { users: Array<{ customAttributes?: string; validSince?: string }> }
    expect(JSON.parse(users[0].customAttributes ?? '{}')).toEqual({ other: 1 })
    expect(Number(users[0].validSince)).toBeGreaterThan(Date.now() / 1000 - 60)
  })

  it('refuses an invalid email', () => {
    expect(() => access('allow', 'pas-une-adresse')).toThrow()
  })
})
