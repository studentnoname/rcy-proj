import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { assertFreeProject } from './management.mjs'
import { verifyBackend } from './verify-backend.mjs'
import { firebaseCLI, projectPath, projectRoot } from '../shared/paths.mjs'

delete process.env.DEBUG
await import('./verify-release.mjs')
await assertFreeProject()
await verifyBackend()
const require = createRequire(projectPath('node_modules/firebase-tools/package.json'))
const auth = require('./lib/auth.js')
const account = auth.getGlobalDefaultAccount()
assert.ok(account, 'Firebase CLI login required')
auth.setActiveAccount({}, account)
const token = await auth.getAccessToken(account.tokens.refresh_token, [
  'https://www.googleapis.com/auth/cloud-platform',
])
const response = await fetch(
  'https://cloudbilling.googleapis.com/v1/projects/rcy-proj/billingInfo',
  { headers: { Authorization: `Bearer ${token.access_token}` } },
)
assert.ok(response.ok, 'Cannot verify Firebase free billing status')
assert.equal(
  (await response.json()).billingEnabled,
  false,
  'Firebase billing is enabled; free-only deployment stopped',
)
const result = spawnSync(
  process.execPath,
  [
    firebaseCLI,
    'deploy',
    '--only',
    'hosting',
    '--config',
    'firebase.free.json',
    '--project',
    'rcy-proj',
    '--non-interactive',
  ],
  { cwd: projectRoot, stdio: 'inherit', env: process.env },
)
if (result.status !== 0) process.exitCode = result.status || 1
