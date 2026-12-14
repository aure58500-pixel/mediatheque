/**
 * Google sign-in (Firebase Authentication) and access check.
 *
 * Any Google account can sign in, but the library opens only once the
 * activateAccess function has confirmed the email is on the owner's allow
 * list and added the `portee` claim to the ID token. Without that claim the
 * security rules refuse every read and write, whatever the interface shows.
 */
import {
  GoogleAuthProvider,
  getRedirectResult,
  onIdTokenChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, describeApiError } from './api'
import { AuthContext, type AuthState } from './authContext'
import { clearFileCache } from './files'
import { getFirebase } from './firebase'

function describeSignInError(error: unknown): string | undefined {
  const code = (error as { code?: string })?.code ?? ''
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return undefined
  if (code === 'auth/network-request-failed') return 'Connexion impossible : vérifiez votre accès à Internet.'
  if (code === 'auth/unauthorized-domain') return 'Ce domaine n’est pas autorisé dans Firebase Authentication.'
  if (code === 'auth/user-disabled') return 'Ce compte a été désactivé.'
  return 'La connexion avec Google a échoué. Réessayez.'
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' })
  const activating = useRef<string | null>(null)

  const activate = useCallback(async (user: User, force = false) => {
    if (activating.current === user.uid && !force) return
    activating.current = user.uid
    setState({ status: 'checking', user })
    try {
      const { granted } = await api.activateAccess()
      if (granted) {
        // The refreshed token carries the claim: onIdTokenChanged moves to `ready`.
        await user.getIdToken(true)
      } else {
        setState({ status: 'denied', user })
      }
    } catch (error) {
      setState({ status: 'denied', user, error: describeApiError(error) })
    }
  }, [])

  useEffect(() => {
    const { auth } = getFirebase()
    getRedirectResult(auth).catch((error: unknown) => setState({ status: 'signed-out', error: describeSignInError(error) }))
    return onIdTokenChanged(auth, async (user) => {
      if (!user) {
        activating.current = null
        setState((current) => (current.status === 'signed-out' ? current : { status: 'signed-out' }))
        return
      }
      const token = await user.getIdTokenResult()
      if (token.claims.portee === true && user.emailVerified) setState({ status: 'ready', user })
      else await activate(user)
    })
  }, [activate])

  const signIn = useCallback(async () => {
    const { auth } = getFirebase()
    const provider = new GoogleAuthProvider()
    provider.setCustomParameters({ prompt: 'select_account' })
    try {
      await signInWithPopup(auth, provider)
    } catch (error) {
      const code = (error as { code?: string })?.code
      // Popups are often blocked on phones: fall back to a full-page redirect.
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        await signInWithRedirect(auth, provider)
        return
      }
      setState({ status: 'signed-out', error: describeSignInError(error) })
    }
  }, [])

  const signOut = useCallback(async () => {
    await clearFileCache()
    await firebaseSignOut(getFirebase().auth)
  }, [])

  const retryAccess = useCallback(async () => {
    const user = getFirebase().auth.currentUser
    if (user) await activate(user, true)
  }, [activate])

  const value = useMemo(() => ({ state, signIn, signOut, retryAccess }), [state, signIn, signOut, retryAccess])
  return <AuthContext value={value}>{children}</AuthContext>
}
