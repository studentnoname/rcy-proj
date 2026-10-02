import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { loadEnv } from 'vite'
import { validateFreeEnv, sources } from './release.mjs'
import { inspectDist } from '../static/verify-dist.mjs'
import { projectRoot, projectPath } from '../shared/paths.mjs'

validateFreeEnv(loadEnv('supabase', projectRoot, 'VITE_'))
const release = JSON.parse(await readFile(projectPath('artifacts/free-release.json'), 'utf8'))
assert.equal(release.repository, 'supabase')
assert.deepEqual(release.sources, await sources(), 'Source changed. Run npm run build:free again.')
assert.deepEqual(
  release.files,
  await inspectDist(projectPath('dist-free')),
  'Release files changed.',
)
if (process.env.GCLOUD_PROJECT) assert.equal(process.env.GCLOUD_PROJECT, 'rcy-proj')
console.log('Verified Supabase frontend release for Firebase Hosting Spark.')
