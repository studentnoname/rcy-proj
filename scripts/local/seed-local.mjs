import { createRequire } from 'node:module'
import { createServer } from 'vite'
import { projectRoot, projectPath } from '../shared/paths.mjs'

// This script is deliberately bound to the demo project and loopback emulators.
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099'
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
const require = createRequire(projectPath('functions/package.json'))
const { initializeApp } = require('firebase-admin/app')
const { getAuth } = require('firebase-admin/auth')
const { getFirestore } = require('firebase-admin/firestore')
initializeApp({ projectId: 'demo-rcy-local' })
const server = await createServer({
  root: projectRoot,
  server: { middlewareMode: true },
  appType: 'custom',
})
try {
  const { mockTeams, mockMissions } = await server.ssrLoadModule('/src/data/mockData.ts')
  const { DEMO_ADMIN } = await server.ssrLoadModule('/src/domain/admin.ts')
  const db = getFirestore()
  for (const [collection, records] of [
    ['teams', mockTeams],
    ['missions', mockMissions],
  ]) {
    for (const record of records) {
      const ref = db.doc(`${collection}/${record.id}`)
      if (!(await ref.get()).exists) await ref.create(record)
    }
  }
  const username = process.env.RCY_LOCAL_ADMIN_ID || DEMO_ADMIN.username
  const password = process.env.RCY_LOCAL_ADMIN_PASSWORD || DEMO_ADMIN.password
  if (!/^[a-zA-Z0-9_-]{3,40}$/.test(username) || password.length < 12 || password.length > 128)
    throw new Error(
      'Administrator ID must be 3–40 letters/digits/_/-; password must be 12–128 characters.',
    )
  const email = `${username.toLowerCase()}@admins.rcy.invalid`
  const auth = getAuth()
  let user
  try {
    user = await auth.getUserByEmail(email)
  } catch (error) {
    if (error.code !== 'auth/user-not-found') throw error
    user = await auth.createUser({ email, password, displayName: username })
    await auth.setCustomUserClaims(user.uid, { admin: true })
  }
  console.log(
    `Local catalog ready; administrator ID: ${username}. Existing submissions and accounts were preserved.`,
  )
} finally {
  await server.close()
}
