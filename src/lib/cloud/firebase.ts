/**
 * Firebase services of the cloud mode. This module (and the Firebase SDK) is
 * only downloaded when the application runs in cloud mode.
 */
import { initializeApp, type FirebaseApp } from 'firebase/app'
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  connectAuthEmulator,
  indexedDBLocalPersistence,
  initializeAuth,
  type Auth,
} from 'firebase/auth'
import {
  CACHE_SIZE_UNLIMITED,
  connectFirestoreEmulator,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore'
import { connectFunctionsEmulator, getFunctions, type Functions } from 'firebase/functions'
import { EMULATOR_HOST, requireCloudConfig } from './config'

export interface FirebaseServices {
  app: FirebaseApp
  auth: Auth
  db: Firestore
  functions: Functions
  bucket: string
}

let services: FirebaseServices | null = null

function supportsPersistentCache(): boolean {
  try {
    return typeof indexedDB !== 'undefined'
  } catch {
    return false
  }
}

export function getFirebase(): FirebaseServices {
  if (services) return services
  const config = requireCloudConfig()
  const app = initializeApp(config.firebase)
  const auth = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
    popupRedirectResolver: browserPopupRedirectResolver,
  })
  // The offline cache keeps the library available without network and lets
  // each device fetch only the documents changed since its last visit.
  const db = initializeFirestore(app, {
    localCache: supportsPersistentCache()
      ? persistentLocalCache({ tabManager: persistentMultipleTabManager(), cacheSizeBytes: CACHE_SIZE_UNLIMITED })
      : memoryLocalCache(),
  })
  const functions = getFunctions(app, config.region)

  if (config.emulators) {
    connectAuthEmulator(auth, `http://${EMULATOR_HOST}:9099`, { disableWarnings: true })
    connectFirestoreEmulator(db, EMULATOR_HOST, 8085)
    connectFunctionsEmulator(functions, EMULATOR_HOST, 5001)
  }
  services = { app, auth, db, functions, bucket: config.firebase.storageBucket }
  return services
}
