import { lazy, Suspense } from 'react'
import { isCloudMode } from '@/lib/cloud/config'

// Two editions from one code base: the cloud médiathèque when a Firebase
// configuration is present at build time, the local score library otherwise
// (GitHub Pages). Each one only downloads its own code.
const Edition = lazy(() =>
  isCloudMode
    ? import('./cloud/CloudApp').then((module) => ({ default: module.CloudApp }))
    : import('./App').then((module) => ({ default: module.App })),
)

export function Root() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-canvas" />}>
      <Edition />
    </Suspense>
  )
}
