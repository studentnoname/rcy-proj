import assert from 'node:assert/strict'
import { createClient } from '@supabase/supabase-js'
import { assertFreeProject, apiKeys, projectUrl, query } from './management.mjs'
const username = process.argv.find((v) => v.startsWith('--username='))?.slice(11)
assert.match(
  username || '',
  /^[A-Za-z0-9_-]{3,40}$/,
  'Provide --username=admin; default is read-only',
)
await assertFreeProject()
const rows = await query(
  `select user_id from rcy.admins where username='${username.toLowerCase()}' and enabled`,
)
assert.equal(rows.length, 1, 'Exactly one enabled administrator must match')
const uid = rows[0].user_id
const { service } = await apiKeys()
const client = createClient(projectUrl, service, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const factors = await client.auth.admin.mfa.listFactors({ userId: uid })
if (factors.error) throw new Error('Cannot list administrator MFA factors')
if (!process.argv.includes('--apply'))
  console.log(JSON.stringify({ username, factors: factors.data.factors.length, apply: false }))
else {
  // Revoke sessions before removing factors; the account owner must log in again.
  await query(`delete from auth.sessions where user_id='${uid}'::uuid`)
  for (const factor of factors.data.factors) {
    const result = await client.auth.admin.mfa.deleteFactor({ userId: uid, id: factor.id })
    if (result.error) throw new Error('MFA recovery incomplete; sessions remain revoked')
  }
  console.log(
    'MFA reset and sessions revoked. The owner must sign in and enroll their authenticator again.',
  )
}
