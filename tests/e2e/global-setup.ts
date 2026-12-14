import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { doc, setDoc } from 'firebase/firestore'
import { USERS } from './helpers'

/** Owner's allow list (normally edited with `npm run access`): two allowed accounts, the intruder is not listed. */
export default async function globalSetup() {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8085').split(':')
  const env = await initializeTestEnvironment({ projectId: 'demo-portee', firestore: { host, port: Number(port) } })
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'config/access'), { emails: [USERS.owner.email, USERS.friend.email] })
  })
  await env.cleanup()
}
