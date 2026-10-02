import { createRequire } from 'node:module'
import { createServer, loadEnv } from 'vite'
import { validateDeploymentEnv } from './deployment-config.mjs'
import { projectRoot, projectPath } from '../shared/paths.mjs'

const args = process.argv.slice(2)
const option = (name) => {
  const value = args.includes(name) ? args[args.indexOf(name) + 1] : undefined
  return value?.startsWith('--') ? undefined : value
}
const { projectId } = validateDeploymentEnv(loadEnv('firebase', projectRoot, 'VITE_'))
if (option('--project') !== projectId)
  throw new Error('Supply --project matching .env.firebase.local')
const username = option('--admin-id')
if (!/^[a-zA-Z0-9_-]{3,40}$/.test(username || ''))
  throw new Error('Supply --admin-id (3–40 letters, digits, _ or -)')
if (Object.entries(process.env).some(([key, value]) => key.endsWith('_EMULATOR_HOST') && value))
  throw new Error('Remove emulator environment variables before production setup')
if (projectId === 'rcy-build-verification') throw new Error('CI fixture cannot be provisioned')
const server = await createServer({
  root: projectRoot,
  server: { middlewareMode: true },
  appType: 'custom',
})
try {
  const { mockTeams: teams, mockMissions: missions } =
    await server.ssrLoadModule('/src/data/mockData.ts')
  console.log(
    `Target: ${projectId}. Create missing catalog only: ${teams.length} teams, ${missions.length} missions. Administrator ID: ${username}. No submissions copied.`,
  )
  if (!args.includes('--apply')) {
    console.log(
      'Plan only. To execute, configure Application Default Credentials and RCY_ADMIN_PASSWORD, then add --apply.',
    )
  } else {
    const password = process.env.RCY_ADMIN_PASSWORD
    if (!password || password.length < 12 || password.length > 128 || password === 'RcyDemo!2026')
      throw new Error('Set a new 12–128 character RCY_ADMIN_PASSWORD; demo password is refused')
    const require = createRequire(projectPath('functions/package.json'))
    const { initializeApp, applicationDefault, deleteApp } = require('firebase-admin/app')
    const { getAuth } = require('firebase-admin/auth')
    const { getFirestore } = require('firebase-admin/firestore')
    const app = initializeApp({ projectId, credential: applicationDefault() })
    try {
      const auth = getAuth(app),
        db = getFirestore(app)
      const email = `${username.toLowerCase()}@admins.rcy.invalid`
      let user
      try {
        user = await auth.getUserByEmail(email)
      } catch (error) {
        if (error.code !== 'auth/user-not-found') throw error
      }
      if (user && user.customClaims?.admin !== true)
        throw new Error(
          'Existing account is not an administrator; no roles or password were changed',
        )
      const records = [
        ...teams.map((value) => ['teams', value]),
        ...missions.map((value) => ['missions', value]),
      ]
      await db.runTransaction(async (tx) => {
        const refs = records.map(([collection, value]) => db.doc(`${collection}/${value.id}`))
        const existing = await tx.getAll(...refs)
        existing.forEach((snapshot, i) => {
          if (!snapshot.exists) tx.create(refs[i], records[i][1])
        })
      })
      if (!user) {
        user = await auth.createUser({ email, password, displayName: username })
        try {
          await auth.setCustomUserClaims(user.uid, { admin: true })
        } catch (error) {
          await auth.deleteUser(user.uid).catch(() => {})
          throw error
        }
      }
      console.log(
        'Missing catalog and administrator prepared. Existing accounts, passwords, scores and submissions preserved.',
      )
    } finally {
      await deleteApp(app)
    }
  }
} finally {
  await server.close()
}
