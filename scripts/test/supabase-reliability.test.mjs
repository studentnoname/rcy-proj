import { test } from 'node:test'
import assert from 'node:assert/strict'
import { postgres } from './postgres.mjs'
import { createSubmitHandler } from '../../supabase/functions/rcy-submit/handler.mjs'
import jpeg from 'jpeg-js'

test('Rules enforce ten-point one-time missions, category/day limits, Korea dates and private queue pagination', async () => {
  const db = await postgres()
  try {
    await db.exec(`insert into rcy.teams values('team01','One'),('team02','Two');
      insert into rcy.missions(id,title,description,base_point,category,one_time,category_daily_limit) values
      ('escape','Escape','',10,'활동형',true,3),('sports','Sports','',1,'활동형',false,3),
      ('president','President','',1,'RCY 연계형',false,1),('officer','Officer','',1,'RCY 연계형',false,1);
      insert into auth.users values('00000000-0000-4000-8000-000000000001',null);
      insert into auth.sessions(id,user_id,not_after) values('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001',null);
      insert into rcy.admins values('00000000-0000-4000-8000-000000000001','admin',true);
      select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false),set_config('request.jwt.claims','{"session_id":"00000000-0000-4000-8000-000000000002"}',false);`)
    const first = (
      await db.query(
        "insert into rcy.submissions(team_id,mission_id,proof_path,submitted_at) values('team01','escape','escape.jpg','2026-09-17T15:00:00Z') returning id",
      )
    ).rows[0].id
    const approved = (await db.query("select public.rcy_review($1,'approve') value", [first]))
      .rows[0].value
    assert.equal(approved.awardedPoint, 10)
    await assert.rejects(
      db.query("select rcy.assert_mission_available('team01','escape','2026-09-30T00:00:00Z')"),
      /1회/,
    )
    await db.exec(
      "insert into rcy.submissions(team_id,mission_id,proof_path,submitted_at) values('team01','sports','a.jpg','2026-09-17T23:00:00Z'),('team01','sports','b.jpg','2026-09-18T01:00:00Z')",
    )
    await assert.rejects(
      db.query("select rcy.assert_mission_available('team01','sports','2026-09-18T14:59:59Z')"),
      /일일/,
    )
    await db.query("select rcy.assert_mission_available('team01','sports','2026-09-18T15:00:00Z')")
    await db.exec(
      "insert into rcy.submissions(team_id,mission_id,proof_path,submitted_at) values('team01','president','c.jpg','2026-09-18T01:00:00Z')",
    )
    await assert.rejects(
      db.query("select rcy.assert_mission_available('team01','officer','2026-09-18T03:00:00Z')"),
      /일일/,
    )
    await db.exec(
      "insert into rcy.submissions(team_id,mission_id,proof_path) select 'team02','sports',gen_random_uuid()::text from generate_series(1,7)",
    )
    await db.exec('set role authenticated')
    const page = (await db.query("select public.rcy_review_page('team02') value")).rows[0].value
    assert.equal(page.total, 7)
    assert.equal(page.items.length, 6)
    const tail = (
      await db.query("select public.rcy_review_page('team02',$1,$2) value", [
        page.next.time,
        page.next.id,
      ])
    ).rows[0].value
    assert.equal(tail.items.length, 1)
    assert.equal(tail.next, null)
    assert.ok(!page.items.some((s) => s.id === tail.items[0].id))
    await db.exec('set role anon')
    await assert.rejects(db.query('select public.rcy_review_page()'), /permission denied/)
  } finally {
    await db.close()
  }
})

test('Upload failures release confirmed reservations, uncertain commits retain photos, expired retries reuse budgets', async () => {
  const db = await postgres()
  try {
    await db.exec(
      "insert into rcy.teams values('team01','Test'); insert into rcy.missions values('sports','Sports','Test',3,'활동형')",
    )
    const call = async (name, args) =>
      (
        await db.query(
          `select public.${name}(${args.map((_, i) => '$' + (i + 1)).join(',')}) result`,
          args,
        )
      ).rows[0].result
    const begin = () =>
      call('rcy_begin_upload', [
        'test_request_000001',
        'a'.repeat(64),
        'b'.repeat(64),
        1024,
        'team01',
        'sports',
        'note',
      ])
    for (let i = 0; i < 210; i++) {
      const claim = await begin()
      assert.equal(await call('rcy_abort_upload', ['test_request_000001', claim.owner]), claim.path)
      await assert.rejects(begin(), (error) => error.code === 'P0409')
      assert.equal(await call('rcy_release_upload', ['test_request_000001', claim.owner]), true)
      assert.equal(await call('rcy_release_upload', ['test_request_000001', claim.owner]), false)
    }
    assert.equal(
      (await db.query("select count::int value from rcy.limits where key='event'")).rows[0].value,
      0,
    )
    const claim = await begin()
    await db.exec("update rcy.upload_requests set lease_until=now()-interval '10 minutes'")
    assert.deepEqual(await begin(), claim)
    assert.equal(
      (await db.query("select count::int value from rcy.limits where key='event'")).rows[0].value,
      1,
    )
    await db.query("insert into storage.objects(bucket_id,name) values('rcy-proofs',$1)", [
      claim.path,
    ])
    const saved = await call('rcy_commit_upload', ['test_request_000001', claim.owner])
    assert.equal(await call('rcy_abort_upload', ['test_request_000001', claim.owner]), null)
    assert.equal(await call('rcy_release_upload', ['test_request_000001', claim.owner]), false)
    assert.deepEqual(await call('rcy_commit_upload', ['test_request_000001', claim.owner]), saved)
  } finally {
    await db.close()
  }
})

test('Public changes return one changed record, tombstones, and a reset for a different epoch', async () => {
  const db = await postgres()
  try {
    await db.exec(
      "insert into rcy.teams values('team01','Test'); insert into rcy.missions values('sports','Sports','Test',3,'활동형')",
    )
    await db.exec(
      "insert into rcy.submissions(team_id,mission_id,proof_path) select 'team01','sports',gen_random_uuid()::text from generate_series(1,4000)",
    )
    const read = async (cursor = null) =>
      (await db.query('select public.rcy_public_changes($1) value', [cursor])).rows[0].value
    const initial = await read()
    assert.equal(initial.changes.length, 4000)
    const id = initial.changes[0].id
    await db.query("update rcy.submissions set note='private change' where id=$1", [id])
    assert.equal((await read(initial.version)).changes.length, 0)
    await db.query('update rcy.submissions set submitted_at=now() where id=$1', [id])
    const changed = await read(initial.version)
    assert.equal(changed.changes.length, 1)
    assert.ok(Buffer.byteLength(JSON.stringify(changed)) < 1000)
    await db.query('delete from rcy.submissions where id=$1', [id])
    assert.deepEqual((await read(changed.version)).deletedIds, [id])
    assert.equal((await read('00000000-0000-0000-0000-000000000000:4')).reset, true)
  } finally {
    await db.close()
  }
})

for (const mode of ['upload-fails', 'commit-response-lost', 'cleanup-fails', 'success']) {
  test(`Deployed Edge handler: ${mode}`, async () => {
    let committed = false,
      removed = false,
      released = false,
      commitCalls = 0
    const saved = { id: 'saved', status: 'pending' }
    const client = {
      rpc: async (name) => {
        if (name === 'rcy_attempt') return { data: null }
        if (name === 'rcy_begin_upload') return { data: { owner: 'owner', path: 'proof.jpg' } }
        if (name === 'rcy_commit_upload') {
          commitCalls++
          if (mode === 'upload-fails' || mode === 'cleanup-fails')
            return { error: { code: 'P0001', message: 'Missing object' } }
          committed = true
          if (mode === 'commit-response-lost' && commitCalls === 1)
            return { error: { code: 'network' } }
          return { data: saved }
        }
        if (name === 'rcy_abort_upload') return { data: committed ? null : 'proof.jpg' }
        if (name === 'rcy_release_upload') {
          released = true
          return { data: true }
        }
        if (name === 'rcy_upload_status') return { data: released ? 'released' : 'pending' }
        throw new Error(name)
      },
      storage: {
        from: () => ({
          upload: async () => ({ error: mode === 'upload-fails' ? { statusCode: '503' } : null }),
          remove: async () => {
            removed = true
            return { error: mode === 'cleanup-fails' ? { message: 'unavailable' } : null }
          },
        }),
      },
    }
    const handler = await createSubmitHandler({ client, jpeg, salt: 'x'.repeat(64), log: () => {} })
    const photo = jpeg
      .encode({ width: 2, height: 2, data: Buffer.alloc(16, 200) }, 70)
      .data.toString('base64')
    const response = await handler(
      new Request('https://example.com', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          teamId: 'team01',
          missionId: 'sports',
          requestId: 'test_request_000001',
          note: '',
          proofBase64: photo,
        }),
      }),
    )
    const body = await response.json()
    if (mode === 'success' || mode === 'commit-response-lost') {
      assert.deepEqual(body, saved)
      assert.equal(removed, false)
      assert.equal(released, false)
    } else if (mode === 'upload-fails') {
      assert.equal(response.status, 503)
      assert.equal(removed, true)
      assert.equal(released, true)
      assert.equal(body.restartAllowed, true)
    } else {
      assert.equal(released, false)
      assert.equal(body.restartAllowed, false)
    }
  })
}
