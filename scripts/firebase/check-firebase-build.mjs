import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { verifyFirebaseRelease } from './firebase-release.mjs'
import { projectRoot, projectPath } from '../shared/paths.mjs'

// Public dummy values for compilation only. Never connects to Firebase or provisions a project.
const env = {
  ...process.env,
  VITE_REPOSITORY: 'firebase',
  VITE_FIREBASE_PROJECT_ID: 'rcy-build-verification',
  VITE_FIREBASE_API_KEY: `AIza${'0'.repeat(35)}`,
  VITE_FIREBASE_APP_ID: '1:123456789:web:abcdef123456',
  VITE_FIREBASE_AUTH_DOMAIN: 'rcy-build-verification.firebaseapp.com',
  VITE_FIREBASE_STORAGE_BUCKET: 'rcy-build-verification.firebasestorage.app',
  VITE_RECAPTCHA_SITE_KEY: '6L' + '0'.repeat(38),
}
execFileSync(process.execPath, [projectPath('scripts/firebase/prepare-firebase.mjs')], {
  cwd: projectRoot,
  env,
  stdio: 'inherit',
  windowsHide: true,
})
const manifest = JSON.parse(await readFile(projectPath('artifacts/firebase-release.json'), 'utf8'))
assert.equal(manifest.repository, 'firebase')
await assert.rejects(verifyFirebaseRelease(projectRoot, 'other-project'), /project differ/)
await assert.rejects(verifyFirebaseRelease(projectRoot, env.VITE_FIREBASE_PROJECT_ID), /CI fixture/)
console.log(
  'Firebase production compilation passed. Wrong-project and CI-fixture deployment blocked.',
)
