import test from 'node:test'
import assert from 'node:assert/strict'
import { validateDeploymentEnv } from '../firebase/deployment-config.mjs'
import { verifyFirebaseRelease, deploymentSources } from '../firebase/firebase-release.mjs'
import { inspectDist } from '../static/verify-dist.mjs'
import { projectRoot, projectPath } from '../shared/paths.mjs'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { resolve, join } from 'node:path'

const env = {
  VITE_REPOSITORY: 'firebase',
  VITE_FIREBASE_PROJECT_ID: 'rcy-build-verification',
  VITE_FIREBASE_API_KEY: `AIza${'0'.repeat(35)}`,
  VITE_FIREBASE_APP_ID: '1:123456789:web:abcdef123456',
  VITE_FIREBASE_AUTH_DOMAIN: 'rcy-build-verification.firebaseapp.com',
  VITE_FIREBASE_STORAGE_BUCKET: 'rcy-build-verification.firebasestorage.app',
  VITE_RECAPTCHA_SITE_KEY: '6L' + '0'.repeat(38),
}
test('production configuration rejects missing values, demo mode and cross-project buckets', () => {
  assert.equal(validateDeploymentEnv(env).projectId, env.VITE_FIREBASE_PROJECT_ID)
  for (const patch of [
    { VITE_REPOSITORY: 'mock' },
    { VITE_REPOSITORY: 'local' },
    { VITE_FIREBASE_PROJECT_ID: 'demo-rcy-local' },
    { VITE_RECAPTCHA_SITE_KEY: '' },
    { VITE_FIREBASE_STORAGE_BUCKET: 'another-project.appspot.com' },
    { VITE_FIREBASE_AUTH_DOMAIN: 'attacker.example' },
    { VITE_FIREBASE_API_KEY: 'YOUR_KEY' },
  ])
    assert.throws(() => validateDeploymentEnv({ ...env, ...patch }))
})
test('deployment guard requires an explicit non-demo target before reading files', async () => {
  await assert.rejects(verifyFirebaseRelease(projectRoot, undefined), /explicit production/)
  await assert.rejects(verifyFirebaseRelease(projectRoot, 'demo-rcy-local'), /explicit production/)
})
test('release guard detects changed assets and backend source after a build', async () => {
  const parent = projectPath('artifacts/deployment-tests')
  await mkdir(parent, { recursive: true })
  const root = await mkdtemp(join(parent, 'release-'))
  try {
    for (const name of [
      'src',
      'public',
      'functions/src',
      'artifacts',
      'dist-firebase/assets',
      'dist-firebase/licenses',
    ])
      await mkdir(resolve(root, name), { recursive: true })
    const inputs = [
      'firebase.json',
      'firestore.rules',
      'firestore.indexes.json',
      'storage.rules',
      'vite.config.ts',
      'index.html',
      'tsconfig.json',
      'package.json',
      'package-lock.json',
      'functions/package.json',
      'functions/package-lock.json',
      'functions/src/index.mjs',
    ]
    for (const name of inputs) await writeFile(resolve(root, name), 'fixture')
    const files = {
      'index.html':
        '<script src="./assets/app.js"></script><link rel="stylesheet" href="./assets/app.css">',
      'favicon.svg': '<svg/>',
      'licenses/lucide.txt': 'fixture',
      'licenses/noto-sans-kr.txt': 'fixture',
      'assets/app.js': 'console.log(1)',
      'assets/app.css': 'body{color:black}',
      'assets/font.woff2': 'font-fixture',
    }
    for (const [path, content] of Object.entries(files))
      await writeFile(resolve(root, 'dist-firebase', path), content)
    const manifest = {
      repository: 'firebase',
      projectId: 'rcy-release-test',
      files: await inspectDist(resolve(root, 'dist-firebase')),
      sources: await deploymentSources(root),
    }
    await writeFile(resolve(root, 'artifacts/firebase-release.json'), JSON.stringify(manifest))
    await verifyFirebaseRelease(root, manifest.projectId)
    await writeFile(resolve(root, 'dist-firebase/assets/app.js'), 'changed')
    await assert.rejects(verifyFirebaseRelease(root, manifest.projectId), /Hosting build changed/)
    await writeFile(resolve(root, 'dist-firebase/assets/app.js'), files['assets/app.js'])
    await writeFile(resolve(root, 'functions/src/index.mjs'), 'changed server')
    await assert.rejects(verifyFirebaseRelease(root, manifest.projectId), /Source changed/)
    assert(await readFile(resolve(root, 'artifacts/firebase-release.json'), 'utf8'))
  } finally {
    // Remove only the unique test directory created inside the workspace above.
    assert(root.startsWith(parent + (process.platform === 'win32' ? '\\' : '/')))
    await rm(root, { recursive: true, force: true })
  }
})
