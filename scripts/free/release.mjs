import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { relative, join } from 'node:path'
import { projectRoot } from '../shared/paths.mjs'

export function validateFreeEnv(env) {
  assert.equal(env.VITE_REPOSITORY, 'supabase', 'Free build requires the Supabase repository')
  assert.equal(
    env.VITE_SUPABASE_URL,
    'https://ycvjhfmoqmxutjnwazgu.supabase.co',
    'Unexpected Supabase project',
  )
  const key = env.VITE_SUPABASE_ANON_KEY
  let claims
  try {
    claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8'))
  } catch {
    /* invalid key */
  }
  assert.equal(claims?.role, 'anon', 'Only a public anon key may be bundled')
  assert.equal(claims?.ref, 'ycvjhfmoqmxutjnwazgu', 'API key belongs to a different project')
  assert.ok(claims.exp > Date.now() / 1000, 'API key expired')
}

export async function sources() {
  const result = {}
  async function visit(path) {
    for (const entry of (await readdir(path, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if (entry.name.startsWith('.')) continue
      const file = join(path, entry.name)
      if (entry.isDirectory()) await visit(file)
      else
        result[relative(projectRoot, file).replaceAll('\\', '/')] = createHash('sha256')
          .update(await readFile(file))
          .digest('hex')
    }
  }
  for (const dir of ['src', 'public', 'supabase', 'scripts/free'])
    await visit(join(projectRoot, dir))
  for (const file of [
    'package.json',
    'package-lock.json',
    'vite.config.ts',
    'firebase.free.json',
    'index.html',
  ])
    result[file] = createHash('sha256')
      .update(await readFile(join(projectRoot, file)))
      .digest('hex')
  return result
}
