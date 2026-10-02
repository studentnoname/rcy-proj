import { test } from 'node:test'
import assert from 'node:assert/strict'
import { postgres } from './postgres.mjs'
import { createProofHandler } from '../../supabase/functions/rcy-proof/handler.mjs'
import { redactPhotos } from '../free/photo-retention.mjs'
const uid = '00000000-0000-4000-8000-000000000001',
  sid = '00000000-0000-4000-8000-000000000002',
  sub = '00000000-0000-4000-8000-000000000003'
test('Backup redaction removes all photo bytes while preserving approved scores and deletion history', () => {
  const backup = {
    photos: [
      { path: 'old.jpg', bytes: 'private' },
      { path: 'keep.jpg', bytes: 'keep' },
    ],
    state: {
      objects: [{ name: 'old.jpg' }, { name: 'keep.jpg' }],
      tables: {
        submissions: [
          {
            proof_path: 'old.jpg',
            awarded_point: 10,
            proof_deleted_at: null,
            proof_delete_pending: true,
          },
        ],
      },
    },
  }
  const result = redactPhotos(backup, ['old.jpg'], '2026-09-19T00:00:00Z')
  assert.deepEqual(result.photos, [{ path: 'keep.jpg', bytes: 'keep' }])
  assert.deepEqual(result.deletedPhotoPaths, ['old.jpg'])
  assert.equal(result.state.tables.submissions[0].awarded_point, 10)
  assert.equal(result.state.tables.submissions[0].proof_deleted_at, '2026-09-19T00:00:00Z')
  assert.ok(!JSON.stringify(result).includes('private'))
})
async function fixture() {
  const db = await postgres()
  await db.exec(`insert into auth.users values('${uid}',null);
    insert into auth.sessions(id,user_id) values('${sid}','${uid}');
    insert into rcy.admins values('${uid}','admin',true);
    insert into rcy.teams values('team01','One'); insert into rcy.missions values('sports','Sports','',1,'활동형');
    insert into rcy.submissions(id,team_id,mission_id,proof_path) values('${sub}','team01','sports','${sub}/${sid}.jpg');
    insert into storage.objects(bucket_id,name) values('rcy-proofs','${sub}/${sid}.jpg');
    select set_config('request.jwt.claim.sub','${uid}',false),set_config('request.jwt.claims','{"session_id":"${sid}","aal":"aal1"}',false);`)
  return db
}
test('Only proxy can read photos; live session, idle expiry and MFA are enforced server-side', async () => {
  const db = await fixture()
  const authorize = async () =>
    (await db.query('select public.rcy_authorize_proof($1,$2,$3,$4) v', [uid, sid, 'aal1', sub]))
      .rows[0].v
  try {
    assert.equal((await authorize()).status, 200)
    assert.equal(
      (await db.query('select public.rcy_photo_security_summary() v')).rows[0].v.allowed,
      1,
    )
    await db.exec('set role anon')
    await assert.rejects(
      db.query('select public.rcy_photo_security_summary()'),
      /permission denied/,
    )
    await db.exec('reset role')
    await db.exec('set role authenticated')
    assert.equal((await db.query('select count(*)::int n from storage.objects')).rows[0].n, 0)
    await assert.rejects(db.query('select public.rcy_proof_path($1)', [sub]), /permission denied/)
    await assert.rejects(authorize(), /permission denied/)
    await db.exec('reset role')
    await db.exec("update auth.sessions set created_at=now()-interval '16 minutes'")
    assert.equal((await authorize()).status, 403)
    assert.equal((await db.query('select public.rcy_touch_admin() v')).rows[0].v, false)
    await db.exec('update auth.sessions set created_at=now()')
    assert.equal((await db.query('select public.rcy_touch_admin() v')).rows[0].v, true)
    await db.query("insert into auth.mfa_factors(user_id,status) values($1,'verified')", [uid])
    assert.equal((await authorize()).status, 403)
    assert.equal(
      (await db.query('select public.rcy_authorize_proof($1,$2,$3,$4) v', [uid, sid, 'aal2', sub]))
        .rows[0].v.status,
      200,
    )
    await db.exec('delete from auth.sessions')
    assert.equal((await authorize()).status, 403)
  } finally {
    await db.close()
  }
})
test('Photo read throttles and expiry preserve scores and wait for confirmed object deletion', async () => {
  const db = await fixture()
  try {
    for (let i = 0; i < 40; i++)
      assert.equal(
        (
          await db.query('select public.rcy_authorize_proof($1,$2,$3,$4) v', [
            uid,
            sid,
            'aal1',
            sub,
          ])
        ).rows[0].v.status,
        200,
      )
    assert.equal(
      (await db.query('select public.rcy_authorize_proof($1,$2,$3,$4) v', [uid, sid, 'aal1', sub]))
        .rows[0].v.status,
      429,
    )
    assert.deepEqual((await db.query('select public.rcy_photo_expiry(true) v')).rows[0].v, [])
    await db.query("select public.rcy_review($1,'approve','')", [sub])
    await db.exec('update rcy.photo_policy set enabled=true,delete_after=now();')
    assert.equal((await db.query('select public.rcy_photo_expiry(true) v')).rows[0].v.length, 1)
    assert.equal((await db.query('select public.rcy_photo_expired($1) v', [sub])).rows[0].v, false)
    await db.exec('delete from storage.objects')
    assert.equal((await db.query('select public.rcy_photo_expired($1) v', [sub])).rows[0].v, true)
    const row = (await db.query('select awarded_point,proof_deleted_at from rcy.submissions'))
      .rows[0]
    assert.equal(row.awarded_point, 1)
    assert.ok(row.proof_deleted_at)
  } finally {
    await db.close()
  }
})
test('Expired draft receipts cannot create delayed duplicates or reveal private fields', async () => {
  const db = await fixture()
  const id = 'new_request_123456',
    hash = 'a'.repeat(64)
  try {
    const resolve = async () =>
      (await db.query('select public.rcy_resolve_upload($1,$2) v', [id, hash])).rows[0].v
    assert.deepEqual(await resolve(), { status: 'released' })
    await assert.rejects(
      db.query('select public.rcy_begin_upload($1,$2,$3,100,$4,$5,$6)', [
        id,
        hash,
        'b'.repeat(64),
        'team01',
        'sports',
        'secret',
      ]),
      /종료된/,
    )
    assert.deepEqual(
      (await db.query('select public.rcy_resolve_upload($1,$2) v', [id, 'c'.repeat(64)])).rows[0].v,
      { status: 'unknown' },
    )
    await db.query(
      "insert into rcy.upload_requests(request_id,fingerprint,submission_id,team_id,mission_id,note,object_path,lease_until,completed) values('completed_request', $1,$2,'team01','sports','secret','private.jpg',now(),true)",
      [hash, sub],
    )
    const receipt = (
      await db.query('select public.rcy_resolve_upload($1,$2) v', ['completed_request', hash])
    ).rows[0].v
    assert.equal(receipt.status, 'completed')
    assert.equal(receipt.submission.id, sub)
    assert.ok(!JSON.stringify(receipt).includes('secret'))
    assert.ok(!JSON.stringify(receipt).includes('.jpg'))
  } finally {
    await db.close()
  }
})
test('Photo proxy rejects unverified tokens/paths and sends bounded private JPEG responses', async () => {
  let reads = 0,
    verified = true,
    status = 200,
    path = `${sub}/${sid}.jpg`
  const client = {
    auth: { getUser: async () => (verified ? { data: { user: { id: uid } } } : { error: true }) },
    rpc: async () => ({ data: { status, path } }),
    storage: {
      from: () => ({
        download: async () => {
          reads++
          return { data: new Blob([new Uint8Array([255, 216, 255, 217])], { type: 'image/jpeg' }) }
        },
      }),
    },
  }
  const handler = createProofHandler({ client, log: () => {} })
  const token = `x.${Buffer.from(JSON.stringify({ sub: uid, session_id: sid, aal: 'aal1' })).toString('base64url')}.x`
  const request = (suffix = `?id=${sub}`, auth = true) =>
    new Request(`https://example.com/rcy-proof${suffix}`, {
      headers: auth ? { Authorization: `Bearer ${token}` } : {},
    })
  assert.equal((await handler(request(undefined, false))).status, 401)
  verified = false
  assert.equal((await handler(request())).status, 401)
  assert.equal(reads, 0)
  verified = true
  status = 403
  assert.equal((await handler(request())).status, 403)
  status = 200
  path = '../other.jpg'
  assert.equal((await handler(request())).status, 503)
  assert.equal(reads, 0)
  path = `${sub}/${sid}.jpg`
  const response = await handler(request())
  assert.equal(response.status, 200)
  assert.match(response.headers.get('cache-control'), /no-store/)
  assert.equal(response.headers.get('content-type'), 'image/jpeg')
  assert.equal((await handler(request(`?id=${sub}&path=secret`))).status, 400)
})
