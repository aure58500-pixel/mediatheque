import { QueryClientProvider } from '@tanstack/react-query'
import { LazyMotion, MotionConfig } from 'motion/react'
import { RouterProvider } from 'react-router'
import { Toaster } from '@/components/ui/Toaster'
import { TooltipProvider } from '@/components/ui/Tooltip'
import { createQueryClient } from '@/lib/data/queryClient'
import { useApplyTheme } from '@/lib/settings/hooks'
import { createLibraryStorage } from '@/lib/storage'
import { StorageProvider } from '@/lib/storage/StorageProvider'
import { router } from './router'

const storage = createLibraryStorage()
const queryClient = createQueryClient()
const loadMotionFeatures = () => import('@/lib/motionFeatures').then((module) => module.default)

export function App() {
  useApplyTheme()
  return (
    <StorageProvider storage={storage}>
      <QueryClientProvider client={queryClient}>
        <LazyMotion features={loadMotionFeatures} strict>
          <MotionConfig reducedMotion="user">
            <TooltipProvider delayDuration={450} skipDelayDuration={250}>
              <RouterProvider router={router} />
              <Toaster />
            </TooltipProvider>
          </MotionConfig>
        </LazyMotion>
      </QueryClientProvider>
    </StorageProvider>
  )
}
