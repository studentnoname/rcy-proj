import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build, loadEnv } from 'vite'
import { validateDeploymentEnv } from './deployment-config.mjs'
import { deploymentSources } from './firebase-release.mjs'
import { inspectDist } from '../static/verify-dist.mjs'
import { measureBuild } from '../static/measure-build.mjs'
import { projectRoot as root } from '../shared/paths.mjs'
const { projectId } = validateDeploymentEnv(loadEnv('firebase', root, 'VITE_'))
await build({ root, mode: 'firebase', build: { outDir: 'dist-firebase' }, logLevel: 'warn' })
const files = await inspectDist(resolve(root, 'dist-firebase'))
for (const file of files.filter((file) => file.path.endsWith('.js'))) {
  const content = await readFile(resolve(root, 'dist-firebase', file.path), 'utf8')
  if (/RcyDemo!2026|demo-rcy-local|http:\/\/127\.0\.0\.1:5001/.test(content))
    throw new Error(`Demo configuration leaked into ${file.path}`)
}
const metrics = await measureBuild(resolve(root, 'dist-firebase'))
if (metrics.initialJavaScriptGzipBytes > 180 * 1024)
  throw new Error('Initial JavaScript exceeds the 180 KiB gzip budget')
await mkdir(resolve(root, 'artifacts'), { recursive: true })
await writeFile(
  resolve(root, 'artifacts/firebase-release.json'),
  JSON.stringify(
    {
      preparedAt: new Date().toISOString(),
      repository: 'firebase',
      projectId,
      cloudVerified: false,
      metrics,
      files,
      sources: await deploymentSources(root),
    },
    null,
    2,
  ),
)
console.log(
  `Firebase build prepared: ${files.length} files, ${metrics.initialJavaScriptGzipBytes} initial JS gzip bytes. Nothing published.`,
)
