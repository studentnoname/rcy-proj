import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import jpeg from 'jpeg-js'
import { createClient } from '@supabase/supabase-js'
import { apiKeys, assertFreeProject, projectUrl, query } from './management.mjs'
import { projectPath } from '../shared/paths.mjs'

await assertFreeProject()
const { anon, service } = await apiKeys()
const client = createClient(projectUrl, anon, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const admin = createClient(projectUrl, anon, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const privileged = createClient(projectUrl, service, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const credential = JSON.parse(
  await readFile(projectPath('artifacts/free-deployment/admin.local.json'), 'utf8'),
)
const ids = []
const results = { checkedAt: new Date().toISOString() }
const ok = (result) => {
  if (result.error) throw new Error(`API failed: ${result.error.code || result.error.name}`)
  return result.data
}
const photo = Buffer.from(
  jpeg.encode({ data: new Uint8Array(64 * 64 * 4).fill(220), width: 64, height: 64 }, 70).data,
).toString('base64')
const baseBody = {
  teamId: 'team12',
  missionId: 'portrait',
  note: 'RCY_DEPLOYMENT_CHECK',
  proofBase64: photo,
}
async function submit(body) {
  const response = await fetch(`${projectUrl}/functions/v1/rcy-submit`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://rcy-proj.web.app',
      apikey: anon,
    },
    body: JSON.stringify(body),
  })
  const data = await response.json()
  assert.ok(response.ok, `Submission HTTP ${response.status}: ${data.error || 'unknown'}`)
  if (!ids.includes(data.id)) ids.push(data.id)
  return data
}
try {
  const catalog = ok(await client.rpc('rcy_catalog'))
  assert.equal(catalog.teams.length, 12)
  assert.equal(catalog.missions.length, 24)
  assert.equal(catalog.missions.filter((m) => m.enabled).length, 22)
  assert.equal(catalog.missions.find((m) => m.id === 'escape').basePoint, 10)
  assert.ok((await client.rpc('rcy_review_queue')).error)
  assert.ok((await client.rpc('rcy_attempt', { p_ip_hash: 'a'.repeat(64) })).error)
  const snapshot = ok(await client.rpc('rcy_public_snapshot'))
  assert.equal(
    snapshot.submissions.length,
    0,
    'Live test requires an unused event; do not overwrite real submissions',
  )
  assert.ok(
    (await client.from('submissions').insert({ status: 'approved', awarded_point: 5 })).error,
  )
  const invalid = await fetch(`${projectUrl}/functions/v1/rcy-submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: anon },
    body: JSON.stringify({ ...baseBody, requestId: randomUUID(), awardedPoint: 5 }),
  })
  assert.equal(invalid.status, 400)
  for (let i = 0; i < 3; i++) {
    const body = { ...baseBody, requestId: randomUUID() }
    const created = await submit(body)
    assert.equal(created.status, 'pending')
    assert.equal(created.awardedPoint, undefined)
    assert.deepEqual(await submit(body), created)
  }
  const publicData = ok(await client.rpc('rcy_public_snapshot'))
  assert.ok(!JSON.stringify(publicData).includes('RCY_DEPLOYMENT_CHECK'))
  assert.ok(!JSON.stringify(publicData).includes('.jpg'))
  ok(
    await admin.auth.signInWithPassword({
      email: `${credential.username}@admins.rcy.invalid`,
      password: credential.password,
    }),
  )
  assert.equal(ok(await admin.rpc('rcy_admin_session')).username, 'admin')
  const queue = ok(await admin.rpc('rcy_review_page', { p_limit: 2 }))
  assert.equal(queue.total, 3)
  assert.equal(queue.items.length, 2)
  assert.ok(queue.next)
  assert.ok((await admin.rpc('rcy_proof_path', { p_submission_id: ids[0] })).error)
  const path = (await query(`select proof_path from rcy.submissions where id='${ids[0]}'::uuid`))[0]
    .proof_path
  assert.ok((await client.storage.from('rcy-proofs').download(path)).error)
  assert.ok((await admin.storage.from('rcy-proofs').download(path)).error)
  assert.ok((await admin.storage.from('rcy-proofs').createSignedUrl(path, 3600)).error)
  const listing = await admin.storage.from('rcy-proofs').list(ids[0])
  assert.ok(listing.error || listing.data.length === 0)
  const photoToken = (await admin.auth.getSession()).data.session.access_token
  const privateUrl = `${projectUrl}/functions/v1/rcy-proof?id=${ids[0]}`
  const deniedPhoto = await fetch(privateUrl, { headers: { apikey: anon } })
  assert.equal(deniedPhoto.status, 401)
  const photoResponse = await fetch(privateUrl, {
    headers: { apikey: anon, Authorization: `Bearer ${photoToken}` },
  })
  assert.equal(photoResponse.status, 200)
  assert.match(photoResponse.headers.get('cache-control'), /no-store/)
  assert.equal(photoResponse.headers.get('x-content-type-options'), 'nosniff')
  const downloaded = await photoResponse.blob()
  assert.equal(jpeg.decode(new Uint8Array(await downloaded.arrayBuffer())).width, 64)
  const { checkMfa } = await import('./check-mfa.mjs')
  results.mfa = await checkMfa(ids[0])
  const approvals = await Promise.all(
    ids
      .slice(0, 2)
      .map((id) => admin.rpc('rcy_review', { p_submission_id: id, p_action: 'approve' })),
  )
  assert.deepEqual(approvals.map((result) => ok(result).awardedPoint).sort(), [1, 5])
  assert.equal(
    ok(
      await admin.rpc('rcy_review', {
        p_submission_id: ids[2],
        p_action: 'reject',
        p_reason: '배포 검증용',
      }),
    ).awardedPoint,
    undefined,
  )
  assert.ok((await admin.rpc('rcy_review', { p_submission_id: ids[0], p_action: 'approve' })).error)
  results.scenarios = [
    'anonymous photo',
    'idempotent retry',
    'private photo',
    'concurrent first/repeat 5+1',
    'reject 0',
    'double review denied',
    'forged point denied',
  ]
  const beforeOnce = ok(await client.rpc('rcy_public_changes'))
  const once = await submit({ ...baseBody, missionId: 'escape', requestId: randomUUID() })
  const delta = ok(await client.rpc('rcy_public_changes', { p_cursor: beforeOnce.version }))
  assert.equal(delta.reset, false)
  assert.equal(delta.changes.length, 1)
  assert.equal(delta.changes[0].id, once.id)
  assert.equal(
    ok(await admin.rpc('rcy_review', { p_submission_id: once.id, p_action: 'approve' }))
      .awardedPoint,
    10,
  )
  for (const missionId of ['escape', 'letter']) {
    const denied = await fetch(`${projectUrl}/functions/v1/rcy-submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: anon },
      body: JSON.stringify({ ...baseBody, missionId, requestId: randomUUID() }),
    })
    assert.ok(!denied.ok, `${missionId} must not accept another submission`)
    assert.equal((await denied.json()).restartAllowed, true)
  }
  results.scenarios.push('one-time 10 points', 'disabled mission denied', 'one-row delta')
  const token = (await admin.auth.getSession()).data.session.access_token
  ok(await admin.auth.signOut({ scope: 'local' }))
  const revoked = await fetch(`${projectUrl}/rest/v1/rpc/rcy_admin_session`, {
    method: 'POST',
    headers: { apikey: anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: '{}',
  })
  assert.equal(await revoked.json(), null, 'Signed-out session still has admin access')
  const revokedPhoto = await fetch(privateUrl, {
    headers: { apikey: anon, Authorization: `Bearer ${token}` },
  })
  assert.ok([401, 403].includes(revokedPhoto.status), 'Revoked token must not retrieve photographs')
  results.logoutRevocation = true
  const current = ok(await client.rpc('rcy_public_changes'))
  const timings = await Promise.all(
    Array.from({ length: 200 }, async () => {
      const start = performance.now()
      const response = await fetch(`${projectUrl}/rest/v1/rpc/rcy_public_changes`, {
        method: 'POST',
        headers: { apikey: anon, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_cursor: current.version }),
      })
      assert.ok(response.ok)
      assert.equal((await response.json()).version, current.version)
      return performance.now() - start
    }),
  )
  timings.sort((a, b) => a - b)
  results.capacity = {
    concurrentRequests: 200,
    successful: 200,
    p95Ms: Math.round(timings[189]),
    maxMs: Math.round(timings.at(-1)),
    scope: 'unchanged delta burst; sustained browsing/upload load not measured',
  }
} finally {
  await admin.auth.signOut({ scope: 'local' }).catch(() => {})
  if (ids.length) {
    assert.ok(ids.every((id) => /^[0-9a-f-]{36}$/.test(id)))
    const list = ids.map((id) => `'${id}'::uuid`).join(',')
    const records = await query(
      `select proof_path from rcy.submissions where id in (${list}) and note='RCY_DEPLOYMENT_CHECK'`,
    )
    assert.equal(records.length, ids.length, 'Cleanup owner mismatch')
    ok(await privileged.storage.from('rcy-proofs').remove(records.map((row) => row.proof_path)))
    await query(
      `begin; delete from rcy.proof_access where submission_id in (${list}); delete from rcy.review_audit where submission_id in (${list}); delete from rcy.upload_requests where submission_id in (${list}); delete from rcy.submissions where id in (${list}) and note='RCY_DEPLOYMENT_CHECK'; commit;`,
    )
  }
}
await writeFile(
  projectPath('artifacts/free-deployment/live-check.json'),
  JSON.stringify(results, null, 2),
)
console.log(JSON.stringify(results, null, 2))
