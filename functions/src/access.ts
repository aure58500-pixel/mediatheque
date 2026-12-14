/**
 * Private by default: a Google account can sign in, but only the emails listed
 * in Firestore `config/access` (`emails: string[]`) receive the `portee`
 * custom claim that the security rules and the callables require.
 *
 * The list is edited with `npm run access -- allow|revoke <email>` (Admin SDK,
 * owner's credentials) or in the Firebase console. Nobody can edit it from
 * the application.
 */
import { onCall } from 'firebase-functions/https'
import { ACCESS_CLAIM, FieldValue, auth, db, log, rateLimit, requireSignedIn, userRef, warn } from './core.js'

async function allowedEmails(): Promise<Set<string>> {
  const snapshot = await db.collection('config').doc('access').get()
  const emails = snapshot.get('emails')
  return new Set(Array.isArray(emails) ? emails.filter((email): email is string => typeof email === 'string').map((email) => email.trim().toLowerCase()) : [])
}

/**
 * Grants (or withdraws) the access claim after checking the allow list.
 * The client then refreshes its ID token so the claim takes effect.
 */
export const activateAccess = onCall({ cors: true }, async (request) => {
  const caller = requireSignedIn(request)
  rateLimit(caller.uid, 'activateAccess', 20)

  const allowed = (await allowedEmails()).has(caller.email)
  const user = await auth.getUser(caller.uid)
  const claims = { ...(user.customClaims ?? {}) }

  if (!allowed) {
    if (claims[ACCESS_CLAIM] === true) {
      delete claims[ACCESS_CLAIM]
      await auth.setCustomUserClaims(caller.uid, claims)
      await auth.revokeRefreshTokens(caller.uid)
    }
    warn('access.denied', caller.uid, { domain: caller.email.split('@')[1] ?? null })
    return { granted: false }
  }

  if (claims[ACCESS_CLAIM] !== true) {
    await auth.setCustomUserClaims(caller.uid, { ...claims, [ACCESS_CLAIM]: true })
  }

  const profile = userRef(caller.uid)
  const existing = await profile.get()
  const identity = {
    email: caller.email,
    displayName: user.displayName ?? null,
    photoURL: user.photoURL ?? null,
    lastSeenAt: Date.now(),
    syncedAt: FieldValue.serverTimestamp(),
  }
  if (existing.exists) await profile.set(identity, { merge: true })
  else await profile.set({ ...identity, createdAt: Date.now(), settings: {}, usage: { bytes: 0, files: 0 } })

  log('access.granted', caller.uid, { firstTime: !existing.exists })
  return { granted: true }
})
