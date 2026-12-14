import type { User } from 'firebase/auth'
import { createContext, use } from 'react'

export type AuthState =
  | { status: 'loading' }
  | { status: 'signed-out'; error?: string }
  | { status: 'checking'; user: User }
  | { status: 'denied'; user: User; error?: string }
  | { status: 'ready'; user: User }

export interface AuthContextValue {
  state: AuthState
  signIn: () => Promise<void>
  signOut: () => Promise<void>
  retryAccess: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = use(AuthContext)
  if (!value) throw new Error('useAuth doit être utilisé dans <AuthProvider>.')
  return value
}
