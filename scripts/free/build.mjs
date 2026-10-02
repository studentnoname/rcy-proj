import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { build, loadEnv } from 'vite'
import { validateFreeEnv, sources } from './release.mjs'
import { inspectDist } from '../static/verify-dist.mjs'
import { measureBuild } from '../static/measure-build.mjs'
import { projectRoot, projectPath } from '../shared/paths.mjs'

validateFreeEnv(loadEnv('supabase', projectRoot, 'VITE_'))
await build({
  root: projectRoot,
  mode: 'supabase',
  build: { outDir: 'dist-free' },
  logLevel: 'warn',
})
const files = await inspectDist(projectPath('dist-free'))
for (const file of files.filter((file) => file.path.endsWith('.js'))) {
  const source = await readFile(projectPath('dist-free', file.path), 'utf8')
  if (/RcyDemo!2026|demo-rcy-local|sb_secret_[A-Za-z0-9_-]{20,}|sbp_[a-f0-9]{40}/.test(source))
    throw new Error('Private or demo configuration in release')
  for (const candidate of source.matchAll(/eyJ[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+/g)) {
    const claims = JSON.parse(Buffer.from(candidate[1], 'base64url').toString('utf8'))
    if (claims.role === 'service_role') throw new Error('Server key found in frontend')
  }
}
const metrics = await measureBuild(projectPath('dist-free'))
if (metrics.initialJavaScriptGzipBytes > 180 * 1024)
  throw new Error('Initial JavaScript exceeds 180 KiB gzip')
await mkdir(projectPath('artifacts'), { recursive: true })
await writeFile(
  projectPath('artifacts/free-release.json'),
  JSON.stringify(
    {
      preparedAt: new Date().toISOString(),
      repository: 'supabase',
      files,
      metrics,
      sources: await sources(),
    },
    null,
    2,
  ),
)
console.log(
  `Free release ready: ${files.length} files, ${metrics.initialJavaScriptGzipBytes} initial JS gzip bytes.`,
)
