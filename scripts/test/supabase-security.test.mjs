import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readInput } from '../../supabase/functions/rcy-submit/proof.mjs'
import { createSubmitHandler } from '../../supabase/functions/rcy-submit/handler.mjs'
import { postgres } from './postgres.mjs'

test('An early rate-limit or database failure never discards an uncertain request ID', async () => {
  for (const code of ['P0429', 'connection_lost']) {
    const handler = await createSubmitHandler({
      client: { rpc: async () => ({ error: { code, message: 'Try later' } }) },
      jpeg: {
        decode() {
          throw new Error('Image work must not run')
        },
      },
      salt: 'x'.repeat(64),
      log: () => {},
    })
    const response = await handler(
      new Request('https://example.com', { method: 'POST', body: '{}' }),
    )
    assert.equal(response.status, code === 'P0429' ? 429 : 503)
    assert.equal((await response.json()).restartAllowed, false)
  }
})

test('Upload parsing bounds both bytes and elapsed time, even with stalled cancellation', async () => {
  const stalled = new Request('https://example.com', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    duplex: 'half',
    body: new ReadableStream({ cancel: () => new Promise(() => {}) }),
  })
  await assert.rejects(readInput(stalled, { timeoutMs: 30 }), (error) => error.status === 408)
  for (const headers of [
    { 'content-type': 'application/json-malicious' },
    { 'content-type': 'application/json', 'content-length': '9999999' },
  ]) {
    const request = new Request('https://example.com', { method: 'POST', headers, body: '{}' })
    await assert.rejects(readInput(request), (error) => [413, 415].includes(error.status))
  }
})

test('CORS rejects foreign sites before database or image work', async () => {
  const handler = await createSubmitHandler({
    client: {
      rpc() {
        throw new Error('must not call')
      },
    },
    jpeg: {},
    salt: 'x'.repeat(64),
  })
  const response = await handler(
    new Request('https://example.com', {
      method: 'POST',
      headers: { origin: 'https://untrusted.invalid' },
      body: '{}',
    }),
  )
  assert.equal(response.status, 403)
  assert.equal(response.headers.has('access-control-allow-origin'), false)
})

test('Spoofed IP signals cannot bypass global minute/day limits; expired IP metadata is pruned', async () => {
  const db = await postgres()
  try {
    await db.exec(
      "insert into rcy.limits values('minute:old',1,0,now()-interval '3 days'),('day-ip:old',1,0,now()-interval '3 days'),('day-team:team01',1,1,now()-interval '3 days'),('event',1,1,'9999-01-01')",
    )
    await db.query('select public.rcy_attempt($1)', ['a'.repeat(64)])
    assert.equal(
      (
        await db.query(
          "select count(*)::int n from rcy.limits where key in ('minute:old','day-ip:old')",
        )
      ).rows[0].n,
      0,
    )
    assert.equal(
      (
        await db.query(
          "select count(*)::int n from rcy.limits where key in ('event','day-team:team01')",
        )
      ).rows[0].n,
      2,
    )
    await db.exec("update rcy.limits set count=600 where key='attempt-minute-global'")
    await assert.rejects(
      db.query('select public.rcy_attempt($1)', ['b'.repeat(64)]),
      (error) => error.code === 'P0429',
    )
    await db.exec(
      "update rcy.limits set count=0 where key='attempt-minute-global'; update rcy.limits set count=6000 where key='attempt-day-global'",
    )
    await assert.rejects(
      db.query('select public.rcy_attempt($1)', ['c'.repeat(64)]),
      (error) => error.code === 'P0429',
    )
  } finally {
    await db.close()
  }
})

test('Retry metadata cleanup preserves completed, active and photographed requests', async () => {
  const db = await postgres()
  try {
    await db.exec(
      "insert into rcy.teams values('team01','One'); insert into rcy.missions values('sports','Sports','',1,'활동형')",
    )
    for (const id of ['released', 'active', 'completed', 'has-photo']) {
      await db.query(
        "insert into rcy.upload_requests(request_id,fingerprint,team_id,mission_id,note,object_path,lease_until,reserved,completed) values($1,'hash','team01','sports','private',$1,now()-interval '8 days',$2,$3)",
        [id, id === 'active', id === 'completed'],
      )
    }
    await db.exec("insert into storage.objects(bucket_id,name) values('rcy-proofs','has-photo')")
    assert.equal((await db.query('select public.rcy_prune_released_uploads() n')).rows[0].n, 1)
    assert.deepEqual(
      (await db.query('select request_id from rcy.upload_requests order by request_id')).rows.map(
        (r) => r.request_id,
      ),
      ['active', 'completed', 'has-photo'],
    )
    await db.exec('set role anon')
    await assert.rejects(
      db.query('select public.rcy_prune_released_uploads()'),
      /permission denied/,
    )
  } finally {
    await db.close()
  }
})

test('All deployed migrations retain table RLS and deny anonymous writes or private RPC access', async () => {
  const db = await postgres()
  try {
    const tables = await db.query(
      "select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='rcy' and c.relkind='r' and not c.relrowsecurity",
    )
    assert.deepEqual(tables.rows, [])
    const anon = await db.query(
      "select proname from pg_proc where pronamespace='public'::regnamespace and left(proname,4)='rcy_' and has_function_privilege('anon',oid,'execute') order by proname",
    )
    assert.deepEqual(
      anon.rows.map((r) => r.proname),
      ['rcy_catalog', 'rcy_is_admin', 'rcy_public_changes', 'rcy_public_snapshot'],
    )
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`set role ${role}`)
      await assert.rejects(
        db.query(
          "select public.rcy_begin_upload('test_request_12345',repeat('a',64),repeat('b',64),100,'team01','sports','')",
        ),
        /permission denied/,
      )
      await assert.rejects(
        db.query("insert into storage.objects(bucket_id,name) values('rcy-proofs','injected.jpg')"),
        /row-level security/,
      )
      await assert.rejects(db.query('select * from rcy.submissions'), /permission denied/)
      await db.exec('reset role')
    }
  } finally {
    await db.close()
  }
})
