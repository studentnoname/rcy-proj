import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { postgres } from './postgres.mjs'
import { createSubmitHandler } from '../../supabase/functions/rcy-submit/handler.mjs'
import { createProofHandler } from '../../supabase/functions/rcy-proof/handler.mjs'
import jpeg from 'jpeg-js'
import { projectPath } from '../shared/paths.mjs'

// Isolated PostgreSQL + the real upload handler. No production connections or data.
const db = await postgres()
const report = {
  environment: 'Local PGlite and in-memory Storage adapter; not hosted Supabase throughput',
  viewers: 200,
  rounds: 20,
  seedRecords: 4000,
  photoSubmissions: 0,
  approvals: 0,
  proofReads: 0,
  queries: 0,
  responseBytes: 0,
  maxChangedRows: 0,
}
try {
  await db.exec(`insert into rcy.teams values('load','Load test');
    insert into rcy.missions values('fixture','Fixture','',5,'교류형');
    insert into auth.users values('00000000-0000-4000-8000-000000000001',null);
    insert into auth.sessions(id,user_id,not_after) values('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001',null);
    insert into rcy.admins values('00000000-0000-4000-8000-000000000001','admin',true);
    select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false),set_config('request.jwt.claims','{"session_id":"00000000-0000-4000-8000-000000000002"}',false);
    insert into rcy.submissions(team_id,mission_id,proof_path) select 'load','fixture',gen_random_uuid()::text from generate_series(1,4000);`)
  const rpc = async (name, args) => {
    assert.match(name, /^rcy_[a-z_]+$/)
    const values = Object.values(args)
    try {
      return {
        data: (
          await db.query(
            `select public.${name}(${values.map((_, i) => '$' + (i + 1)).join(',')}) value`,
            values,
          )
        ).rows[0].value,
      }
    } catch (error) {
      return { error: { code: error.code, message: error.message } }
    }
  }
  const photos = new Map()
  const client = {
    auth: {
      getUser: async () => ({ data: { user: { id: '00000000-0000-4000-8000-000000000001' } } }),
    },
    rpc,
    storage: {
      from: () => ({
        upload: async (path, bytes) => {
          photos.set(path, bytes)
          await db.query("insert into storage.objects(bucket_id,name) values('rcy-proofs',$1)", [
            path,
          ])
          return { error: null }
        },
        download: async (path) => ({ data: new Blob([photos.get(path)], { type: 'image/jpeg' }) }),
        remove: async (paths) => {
          await db.query('delete from storage.objects where name=any($1::text[])', [paths])
          return { error: null }
        },
      }),
    },
  }
  const handler = await createSubmitHandler({
    client,
    jpeg,
    salt: 'load-only'.repeat(8),
    log: () => {},
  })
  const proofHandler = createProofHandler({ client, log: () => {} })
  const token = `x.${Buffer.from(JSON.stringify({ sub: '00000000-0000-4000-8000-000000000001', session_id: '00000000-0000-4000-8000-000000000002', aal: 'aal1' })).toString('base64url')}.x`
  const pixels = Buffer.alloc(480 * 360 * 4)
  for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 71 + (i >> 8) * 13) % 256
  const proof = jpeg.encode({ width: 480, height: 360, data: pixels }, 40).data.toString('base64')
  report.inputPhotoBytes = Buffer.from(proof, 'base64').length
  const initial = (await rpc('rcy_public_changes', { p_cursor: null })).data
  const cursors = Array(200).fill(initial.version)
  const durations = []
  const started = performance.now()
  for (let round = 0; round < 20; round++) {
    const write = async () => {
      const response = await handler(
        new Request('https://local.test', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            teamId: 'load',
            missionId: 'fixture',
            requestId: `load_request_${String(round).padStart(8, '0')}`,
            note: 'fixture',
            proofBase64: proof,
          }),
        }),
      )
      const saved = await response.json()
      assert.equal(response.status, 201, JSON.stringify(saved))
      report.photoSubmissions++
      const reviewed = await rpc('rcy_review', {
        p_submission_id: saved.id,
        p_action: 'approve',
        p_reason: '',
      })
      assert.ok(!reviewed.error)
      report.approvals++
      const photo = await proofHandler(
        new Request(`https://local.test/rcy-proof?id=${saved.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      )
      assert.equal(photo.status, 200)
      assert.ok((await photo.arrayBuffer()).byteLength > 0)
      report.proofReads++
    }
    await Promise.all([
      ...cursors.map(async (cursor, index) => {
        const begin = performance.now()
        const response = await rpc('rcy_public_changes', { p_cursor: cursor })
        assert.ok(!response.error)
        durations.push(performance.now() - begin)
        cursors[index] = response.data.version
        report.queries++
        report.responseBytes += Buffer.byteLength(JSON.stringify(response.data))
        report.maxChangedRows = Math.max(report.maxChangedRows, response.data.changes.length)
      }),
      write(),
    ])
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  durations.sort((a, b) => a - b)
  report.elapsedSeconds = Number(((performance.now() - started) / 1000).toFixed(2))
  report.queryP95Ms = Number(durations[Math.ceil(durations.length * 0.95) - 1].toFixed(2))
  report.finalScore = (
    await db.query('select sum(awarded_point)::int value from rcy.submissions')
  ).rows[0].value
  assert.equal(report.finalScore, 24)
  assert.ok(report.maxChangedRows <= 2)
  await mkdir(projectPath('artifacts/backend-update'), { recursive: true })
  await writeFile(
    projectPath('artifacts/backend-update/capacity.json'),
    JSON.stringify(report, null, 2),
  )
  console.log(JSON.stringify(report, null, 2))
} finally {
  await db.close()
}
