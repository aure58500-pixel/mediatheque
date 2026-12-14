import { readFileSync } from 'node:fs'
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'

export const PROJECT_ID = 'demo-portee'
export const BUCKET = `${PROJECT_ID}.appspot.com`

function hostPort(variable: string, fallback: string): { host: string; port: number } {
  const [host, port] = (process.env[variable] ?? fallback).split(':')
  return { host, port: Number(port) }
}

export async function rulesEnvironment(): Promise<RulesTestEnvironment> {
  return initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), ...hostPort('FIRESTORE_EMULATOR_HOST', '127.0.0.1:8085') },
    storage: { rules: readFileSync('storage.rules', 'utf8'), ...hostPort('FIREBASE_STORAGE_EMULATOR_HOST', '127.0.0.1:9199') },
  })
}

/** ID token claims of a user allowed to use the library. */
export const allowed = (email: string) => ({ email, email_verified: true, portee: true })
