import assert from 'node:assert/strict'
import { createClient } from '@supabase/supabase-js'
import { apiKeys, projectUrl, assertFreeProject, query } from './management.mjs'

await assertFreeProject()
const expired = await query(
  "select request_id,owner,object_path from rcy.upload_requests where not completed and reserved and lease_until<now()-interval '1 minute'",
)
const orphans = await query(
  "select o.name from storage.objects o where o.bucket_id='rcy-proofs' and o.created_at<now()-interval '1 day' and not exists(select 1 from rcy.submissions s where s.proof_path=o.name) and not exists(select 1 from rcy.upload_requests u where u.object_path=o.name)",
)
console.log(
  JSON.stringify({
    expiredReservations: expired.length,
    unreferencedPhotos: orphans.length,
    apply: process.argv.includes('--apply'),
  }),
)
if (process.argv.includes('--apply')) {
  const { service } = await apiKeys()
  const client = createClient(projectUrl, service, { auth: { persistSession: false } })
  for (const record of expired) {
    // Row locking serializes abort with commit; active retries are rechecked before claiming.
    const { data: path, error } = await client.rpc('rcy_cleanup_expired', {
      p_request_id: record.request_id,
      p_owner: record.owner,
    })
    if (error) throw new Error('Could not safely claim expired reservation')
    if (!path) continue
    assert.equal(path, record.object_path)
    const removed = await client.storage.from('rcy-proofs').remove([path])
    if (removed.error) throw new Error('Photo removal failed; reservation retained')
    const released = await client.rpc('rcy_release_upload', {
      p_request_id: record.request_id,
      p_owner: record.owner,
    })
    if (released.error || !released.data) throw new Error('Reservation retained for follow-up')
  }
  // Unknown orphan objects are reported, not deleted automatically.
  const pruned = await client.rpc('rcy_prune_released_uploads')
  if (pruned.error) throw new Error('Could not prune expired failed-request metadata')
  console.log(
    `Expired reservations reconciled; ${pruned.data} old failed requests removed. Review unrelated orphan objects separately.`,
  )
}
