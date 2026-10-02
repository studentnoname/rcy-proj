import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { distRoot, inspectDist } from './verify-dist.mjs'
import { projectRoot as root } from '../shared/paths.mjs'

// Invoked by release:prepare only after the full check command has succeeded.
const files = await inspectDist()
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const generatedAt = new Date().toISOString()
const releaseDir = join(root, 'artifacts', 'releases', generatedAt.replace(/[:.]/g, '-'))
await mkdir(releaseDir, { recursive: true })
const archiveName = 'rcy-chinba-demo.tar.gz'
const archive = join(releaseDir, archiveName)
execFileSync('tar', ['-czf', archive, '-C', distRoot, '.'], { windowsHide: true })
const archived = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8', windowsHide: true })
  .split(/\r?\n/)
  .filter((path) => path && !path.endsWith('/'))
  .map((path) => path.replace(/^\.\//, ''))
  .sort()
assert.deepEqual(
  archived,
  files.map((file) => file.path).sort(),
  'Archive contents differ from the checked build',
)
const entry = execFileSync('tar', ['-xOzf', archive, './index.html'], { windowsHide: true })
assert.equal(digest(entry), files.find((file) => file.path === 'index.html').sha256)

function git(...args) {
  try {
    return execFileSync('git', ['-c', `safe.directory=${root.replaceAll('\\', '/')}`, ...args], {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return null
  }
}
const status = git('status', '--porcelain')
const hash = digest(await readFile(archive))
const report = {
  generatedAt,
  mode: 'mock-demo',
  commit: git('rev-parse', '--verify', 'HEAD'),
  branch: git('symbolic-ref', '--quiet', '--short', 'HEAD'),
  workingTreeChanges: status === null ? null : status.length > 0,
  nodeVersion: process.version,
  lockfileSha256: digest(await readFile(join(root, 'package-lock.json'))),
  archive: archiveName,
  sha256: hash,
  totalBytes: files.reduce((sum, file) => sum + file.bytes, 0),
  files,
}
await writeFile(join(releaseDir, 'release-manifest.json'), JSON.stringify(report, null, 2) + '\n')
await writeFile(join(releaseDir, 'SHA256SUMS.txt'), `${hash}  ${archiveName}\n`)
console.log(`Prepared local release: ${releaseDir}`)
console.log(`Verified ${files.length} archive entries. Nothing has been published.`)
