import assert from 'node:assert/strict'
import { randomUUID, randomBytes, createHmac } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { apiKeys, projectUrl, query } from './management.mjs'
export async function checkMfa(submissionId) {
  const { anon, service } = await apiKeys()
  const opts = { auth: { persistSession: false, autoRefreshToken: false } }
  const privileged = createClient(projectUrl, service, opts),
    user = createClient(projectUrl, anon, opts)
  const email = `security-check-${randomUUID()}@admins.rcy.invalid`,
    password = randomBytes(30).toString('base64url')
  const created = await privileged.auth.admin.createUser({ email, password, email_confirm: true })
  assert.ok(!created.error, 'Cannot create isolated MFA test account')
  const uid = created.data.user.id
  try {
    await query(
      `insert into rcy.admins(user_id,username) values('${uid}'::uuid,'security_check_${uid.replaceAll('-', '')}')`,
    )
    const login = await user.auth.signInWithPassword({ email, password })
    assert.ok(!login.error)
    const oldToken = login.data.session.access_token
    const enrollment = await user.auth.mfa.enroll({ factorType: 'totp' })
    assert.ok(!enrollment.error, 'TOTP enrollment unavailable')
    let bits = ''
    for (const c of enrollment.data.totp.secret.toUpperCase().replace(/=+$/, '')) {
      const index = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c)
      assert.ok(index >= 0)
      bits += index.toString(2).padStart(5, '0')
    }
    const secret = Buffer.from((bits.match(/.{8}/g) || []).map((byte) => parseInt(byte, 2)))
    const counter = Buffer.alloc(8)
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)))
    const digest = createHmac('sha1', secret).update(counter).digest(),
      offset = digest.at(-1) & 15
    const code = ((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6, '0')
    const verified = await user.auth.mfa.challengeAndVerify({ factorId: enrollment.data.id, code })
    assert.ok(!verified.error, 'TOTP verification unavailable')
    const endpoint = `${projectUrl}/functions/v1/rcy-proof?id=${submissionId}`
    const blocked = await fetch(endpoint, {
      headers: { apikey: anon, Authorization: `Bearer ${oldToken}` },
    })
    assert.equal(blocked.status, 403, 'Password-only token must fail once MFA is enrolled')
    const token = (await user.auth.getSession()).data.session.access_token
    const allowed = await fetch(endpoint, {
      headers: { apikey: anon, Authorization: `Bearer ${token}` },
    })
    assert.equal(allowed.status, 200, 'Verified MFA administrator must see assigned evidence')
    await allowed.arrayBuffer()
    await user.auth.signOut({ scope: 'local' })
    const revoked = await fetch(endpoint, {
      headers: { apikey: anon, Authorization: `Bearer ${token}` },
    })
    assert.ok([401, 403].includes(revoked.status))
    return { enrollment: true, passwordOnlyDenied: true, verifiedAllowed: true, logoutDenied: true }
  } finally {
    await query(
      `delete from rcy.proof_access where user_id='${uid}'::uuid; delete from rcy.admin_activity where user_id='${uid}'::uuid`,
    )
    const removed = await privileged.auth.admin.deleteUser(uid)
    assert.ok(!removed.error, 'Temporary MFA test account cleanup failed')
  }
}
