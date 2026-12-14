/**
 * Cloud mode is enabled when the Firebase web configuration is present at
 * build time (VITE_FIREBASE_* variables). Without it, the application keeps
 * working as before: a local library stored in the browser (IndexedDB).
 *
 * The Firebase web configuration is not a secret (it only identifies the
 * project; access is enforced by Authentication and the security rules), but
 * it is still never committed: the deployment pipeline reads it with
 * `firebase apps:sdkconfig` (see infra/deploy.sh).
 */
export interface CloudConfig {
  firebase: {
    apiKey: string
    authDomain: string
    projectId: string
    storageBucket: string
    appId: string
    messagingSenderId?: string
  }
  /** Region of the Cloud Functions. */
  region: string
  /** Local development and tests: connect to the Firebase emulators. */
  emulators: boolean
}

function readConfig(): CloudConfig | null {
  const env = import.meta.env
  const apiKey = env.VITE_FIREBASE_API_KEY as string | undefined
  const projectId = env.VITE_FIREBASE_PROJECT_ID as string | undefined
  if (!apiKey || !projectId) return null
  return {
    firebase: {
      apiKey,
      projectId,
      authDomain: (env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined) ?? `${projectId}.firebaseapp.com`,
      storageBucket: (env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined) ?? `${projectId}.firebasestorage.app`,
      appId: (env.VITE_FIREBASE_APP_ID as string | undefined) ?? '',
      messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
    },
    region: (env.VITE_FUNCTIONS_REGION as string | undefined) ?? 'europe-west9',
    emulators: env.VITE_USE_EMULATORS === 'true',
  }
}

export const cloudConfig = readConfig()
export const isCloudMode = cloudConfig !== null

export const EMULATOR_HOST = (import.meta.env.VITE_EMULATOR_HOST as string | undefined) ?? '127.0.0.1'

/** Firebase Storage endpoint (uploads and authenticated downloads). */
export const storageEndpoint = () =>
  cloudConfig?.emulators ? `http://${EMULATOR_HOST}:9199` : 'https://firebasestorage.googleapis.com'

export function requireCloudConfig(): CloudConfig {
  if (!cloudConfig) throw new Error('Configuration Firebase absente.')
  return cloudConfig
}
