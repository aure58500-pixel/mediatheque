/**
 * Cloud edition of Portée: Google sign-in, then the universal media library
 * backed by Firestore, Cloud Storage and Cloud Functions.
 */
import { QueryClientProvider } from '@tanstack/react-query'
import { LazyMotion, MotionConfig } from 'motion/react'
import { RouterProvider } from 'react-router'
import { Toaster } from '@/components/ui/Toaster'
import { TooltipProvider } from '@/components/ui/Tooltip'
import { AccessDeniedScreen, SignInScreen, SplashScreen } from '@/features/auth/AuthScreens'
import { AuthProvider } from '@/lib/cloud/auth'
import { useAuth } from '@/lib/cloud/authContext'
import { CloudSessionProvider } from '@/lib/cloud/session'
import { createQueryClient } from '@/lib/data/queryClient'
import { useApplyTheme } from '@/lib/settings/hooks'
import { cloudRouter } from './router'

const queryClient = createQueryClient()
const loadMotionFeatures = () => import('@/lib/motionFeatures').then((module) => module.default)

function AuthGate() {
  const { state } = useAuth()
  switch (state.status) {
    case 'loading':
      return <SplashScreen />
    case 'checking':
      return <SplashScreen label="Vérification de votre accès" />
    case 'signed-out':
      return <SignInScreen error={state.error} />
    case 'denied':
      return <AccessDeniedScreen email={state.user.email} error={state.error} />
    case 'ready':
      return (
        <CloudSessionProvider user={state.user}>
          <RouterProvider router={cloudRouter} />
        </CloudSessionProvider>
      )
  }
}

export function CloudApp() {
  useApplyTheme()
  return (
    <QueryClientProvider client={queryClient}>
      <LazyMotion features={loadMotionFeatures} strict>
        <MotionConfig reducedMotion="user">
          <TooltipProvider delayDuration={450} skipDelayDuration={250}>
            <AuthProvider>
              <AuthGate />
            </AuthProvider>
            <Toaster />
          </TooltipProvider>
        </MotionConfig>
      </LazyMotion>
    </QueryClientProvider>
  )
}
