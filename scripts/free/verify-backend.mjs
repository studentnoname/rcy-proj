import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { query, projectUrl } from './management.mjs'
import { projectPath } from '../shared/paths.mjs'
import { SUBMIT_PROTOCOL } from '../../supabase/functions/rcy-submit/handler.mjs'
import { PROOF_PROTOCOL } from '../../supabase/functions/rcy-proof/handler.mjs'

export async function verifyBackend() {
  const hash = (text) => createHash('sha256').update(text).digest('hex')
  const history = await query(
    'select version,statements from supabase_migrations.schema_migrations order by version',
  )
  for (const name of (await readdir(projectPath('supabase/migrations'))).filter((n) =>
    n.endsWith('.sql'),
  )) {
    const applied = history.find((h) => h.version === name.split('_')[0])
    assert.ok(applied, `Deploy the database migration before Hosting: ${name}`)
    assert.equal(
      hash(applied.statements.join('\n')),
      hash(await readFile(projectPath('supabase/migrations', name), 'utf8')),
      `Server migration differs: ${name}`,
    )
  }
  const response = await fetch(`${projectUrl}/functions/v1/rcy-submit`, {
    signal: AbortSignal.timeout(15_000),
  })
  assert.equal(response.status, 200, 'Deploy the matching Edge Function before Hosting')
  assert.equal(
    (await response.json()).protocol,
    SUBMIT_PROTOCOL,
    'Edge protocol does not match this frontend',
  )
  console.log('Database migration hashes and Edge protocol match this release.')
  const proof = await fetch(`${projectUrl}/functions/v1/rcy-proof/health`, {
    signal: AbortSignal.timeout(15_000),
  })
  assert.equal(proof.status, 200, 'Deploy the private photo Edge Function')
  assert.equal((await proof.json()).protocol, PROOF_PROTOCOL)
  const storage = await query("select public from storage.buckets where id='rcy-proofs'")
  assert.equal(storage[0]?.public, false, 'Photos must remain private')
  const pathAccess = await query(
    "select has_function_privilege('authenticated','public.rcy_proof_path(uuid)','execute') allowed",
  )
  assert.equal(pathAccess[0]?.allowed, false, 'Client photo-path access must be disabled')
}
