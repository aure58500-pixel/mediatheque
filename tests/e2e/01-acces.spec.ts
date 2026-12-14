/**
 * Private by default: Google sign-in, access refused to an account that is
 * not on the owner's allow list, access granted to an allowed one, sign-out.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { USERS, currentUser, expectNoCspViolation, newApp, shot, signIn } from './helpers'

test.describe.configure({ mode: 'serial' })

let context: BrowserContext
let page: Page

test.beforeAll(async ({ browser }) => {
  ;({ context, page } = await newApp(browser))
})
test.afterAll(async () => context.close())

test('la médiathèque est privée : écran de connexion', async () => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Portée' })).toBeVisible()
  await expect(page.getByText('Accès privé')).toBeVisible()
  await shot(page, '01-connexion')
  // Deep links also stop at the sign-in screen (Hosting rewrite to index.html).
  await page.goto('/films')
  await expect(page.getByRole('button', { name: 'Continuer avec Google' })).toBeVisible()
  await expectNoCspViolation(page)
})

test('un compte Google non autorisé est refusé', async () => {
  await signIn(page, USERS.intruder, { expectAccess: false })
  await expect(page.getByText(USERS.intruder.email)).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Navigation principale' })).toHaveCount(0)
  await shot(page, '02-acces-refuse')

  // Even with a valid Google session, the backend refuses everything without the access claim.
  const { token } = await currentUser(page)
  const denied = await page.evaluate(async (idToken) => {
    const response = await fetch('http://127.0.0.1:5001/demo-portee/europe-west9/getMediaUrls', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ data: { requests: [{ id: 'abcdefghijklmnopqrst', purpose: 'stream' }] } }),
    })
    return { status: response.status, body: await response.json() }
  }, token)
  expect(denied.status).toBe(403)
  expect(denied.body.error.status).toBe('PERMISSION_DENIED')

  await page.getByRole('button', { name: 'Utiliser un autre compte' }).click()
  await expect(page.getByRole('button', { name: 'Continuer avec Google' })).toBeVisible()
})

test('le propriétaire autorisé ouvre sa médiathèque', async () => {
  await signIn(page, USERS.owner)
  // The deep link requested before signing in (/films) is kept: back to the home page.
  await expect(page.getByRole('heading', { name: 'Films', level: 1 })).toBeVisible()
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Camille')
  await expect(page.getByRole('heading', { name: 'Votre médiathèque est prête' })).toBeVisible()
  await shot(page, '03-accueil-vide')
  await expectNoCspViolation(page)
})

test('déconnexion puis reconnexion', async () => {
  await page.goto('/parametres')
  await expect(page.getByText(USERS.owner.email).first()).toBeVisible()
  await page.getByRole('button', { name: 'Se déconnecter' }).click()
  await expect(page.getByRole('button', { name: 'Continuer avec Google' })).toBeVisible()
  await signIn(page, USERS.owner)
  // Back where the user was (the settings page), with the same account.
  await expect(page.getByRole('heading', { name: 'Paramètres', level: 1 })).toBeVisible()
  await expect(page.getByText(USERS.owner.email).first()).toBeVisible()
})
