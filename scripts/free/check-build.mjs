import { build } from 'vite'
import { inspectDist } from '../static/verify-dist.mjs'
import { projectRoot, projectPath } from '../shared/paths.mjs'

// Only public fixture configuration: CI never needs deployment credentials.
process.env.VITE_REPOSITORY = 'supabase'
process.env.VITE_SUPABASE_URL = 'https://ycvjhfmoqmxutjnwazgu.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY = 'public-build-fixture'
await build({
  root: projectRoot,
  mode: 'free-check',
  build: { outDir: 'artifacts/free-check-dist' },
  logLevel: 'warn',
})
await inspectDist(projectPath('artifacts/free-check-dist'))
console.log('Supabase frontend compilation and assets verified with public fixture settings.')
