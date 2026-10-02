import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdir, readFile, lstat } from 'node:fs/promises'
import { resolve, relative, sep } from 'node:path'
import { inspectDist } from '../static/verify-dist.mjs'

export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
export async function deploymentSources(root) {
  const paths = [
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
  ]
  async function walk(directory) {
    for (const name of await readdir(directory)) {
      const path = resolve(directory, name)
      const info = await lstat(path)
      assert(!info.isSymbolicLink(), 'Deployment source must not be a symlink')
      if (info.isDirectory()) await walk(path)
      else paths.push(relative(root, path).split(sep).join('/'))
    }
  }
  for (const directory of ['src', 'public', 'functions/src']) await walk(resolve(root, directory))
  return Promise.all(
    paths
      .sort()
      .map(async (path) => ({ path, sha256: digest(await readFile(resolve(root, path))) })),
  )
}

export async function verifyFirebaseRelease(root, projectId) {
  assert(projectId && !projectId.startsWith('demo-'), 'Pass an explicit production project ID')
  const manifest = JSON.parse(
    await readFile(resolve(root, 'artifacts/firebase-release.json'), 'utf8'),
  )
  assert.equal(manifest.repository, 'firebase', 'A Mock or local build cannot be published here')
  assert.equal(manifest.projectId, projectId, 'Build project and deployment project differ')
  assert.notEqual(projectId, 'rcy-build-verification', 'CI fixture is not a deployable project')
  assert.deepEqual(
    await inspectDist(resolve(root, 'dist-firebase')),
    manifest.files,
    'Hosting build changed; rebuild before deployment',
  )
  assert.deepEqual(
    await deploymentSources(root),
    manifest.sources,
    'Source changed; rebuild before deployment',
  )
  return manifest
}
