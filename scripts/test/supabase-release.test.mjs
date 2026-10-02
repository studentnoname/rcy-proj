import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateFreeEnv } from '../free/release.mjs'

test('Free release rejects server credentials, foreign projects and expired keys', () => {
  const key = (claims) =>
    `header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`
  const claims = { role: 'anon', ref: 'ycvjhfmoqmxutjnwazgu', exp: Date.now() / 1000 + 3600 }
  const env = {
    VITE_REPOSITORY: 'supabase',
    VITE_SUPABASE_URL: 'https://ycvjhfmoqmxutjnwazgu.supabase.co',
    VITE_SUPABASE_ANON_KEY: key(claims),
  }
  assert.doesNotThrow(() => validateFreeEnv(env))
  for (const unsafe of [{ role: 'service_role' }, { ref: 'another-project' }, { exp: 1 }])
    assert.throws(() =>
      validateFreeEnv({ ...env, VITE_SUPABASE_ANON_KEY: key({ ...claims, ...unsafe }) }),
    )
  assert.throws(() => validateFreeEnv({ ...env, VITE_SUPABASE_ANON_KEY: 'sb_secret_example' }))
  assert.throws(() => validateFreeEnv({ ...env, VITE_SUPABASE_URL: 'https://other.supabase.co' }))
  assert.throws(() => validateFreeEnv({ ...env, VITE_REPOSITORY: 'mock' }))
})
