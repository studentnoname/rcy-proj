import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import { readBackup } from './backup.mjs'
import { projectPath } from '../shared/paths.mjs'

// Offline restore rehearsal. Production restore is deliberately a separate operator procedure.
const backup = await readBackup(process.argv[2])
const db = new PGlite()
const quote = (value) => `'${value.replaceAll("'", "''")}'`
const digest = (value) => createHash('sha256').update(value).digest('hex')
try {
  const original = await readFile(projectPath('scripts/test/supabase.test.mjs'), 'utf8')
  await db.exec(original.match(/await db\.exec\(`([\s\S]*?)`\)/)[1])
  await db.exec("set timezone='UTC'")
  const versions = backup.history.length
    ? backup.history.map((h) => h.version)
    : [backup.migrations[0].name.split('_')[0]]
  for (const migration of backup.migrations.filter((m) =>
    versions.includes(m.name.split('_')[0]),
  )) {
    assert.equal(digest(migration.sql), migration.sha256)
    await db.exec(migration.sql)
  }
  // Auth is supplied by Supabase in production. Here verify the preserved role references.
  for (const user of backup.state.authUsers)
    await db.query('insert into auth.users(id,banned_until) values($1,$2)', [
      user.id,
      user.banned_until,
    ])
  await db.exec("set session_replication_role='replica'")
  const tables = Object.keys(backup.state.tables)
  await db.exec(`truncate ${tables.map((table) => `rcy."${table}"`).join(',')}`)
  for (const [table, rows] of Object.entries(backup.state.tables)) {
    assert.match(table, /^[a-z_]+$/)
    await db.exec(
      `insert into rcy."${table}" select * from jsonb_populate_recordset(null::rcy."${table}",${quote(JSON.stringify(rows))}::jsonb)`,
    )
    const actual = (
      await db.query(
        `select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb) data from rcy."${table}" t`,
      )
    ).rows[0].data
    // JSON timestamp display varies across PostgreSQL versions; compare structured row values.
    const normalize = (items) =>
      items.map((item) => JSON.stringify(item, Object.keys(item).sort())).sort()
    assert.ok(
      JSON.stringify(normalize(actual)) === JSON.stringify(normalize(rows)),
      `Restore mismatch: ${table}`,
    )
  }
  await db.exec("set session_replication_role='origin'")
  for (const photo of backup.photos)
    assert.equal(digest(Buffer.from(photo.bytes, 'base64')), photo.sha256)
  const deleted = new Set(backup.deletedPhotoPaths || [])
  for (const row of backup.state.tables.submissions)
    if (row.proof_deleted_at) deleted.add(row.proof_path)
  assert.ok(
    backup.photos.every((p) => !deleted.has(p.path)),
    'Deleted photos must not be restored',
  )
  const referenced = new Set(
    backup.state.tables.submissions
      .filter((s) => !deleted.has(s.proof_path))
      .map((s) => s.proof_path),
  )
  for (const path of referenced)
    assert.ok(
      backup.photos.some((p) => p.path === path),
      'Referenced photo is missing',
    )
  const score = (
    await db.query(
      "select coalesce(sum(awarded_point),0)::int score from rcy.submissions where status='approved'",
    )
  ).rows[0].score
  console.log(
    JSON.stringify({
      restoredTables: tables.length,
      submissions: referenced.size,
      photos: backup.photos.length,
      totalScore: score,
      authRecordsPreserved: backup.state.authUsers.length,
      authLogin: 'Requires a real Supabase restore rehearsal; not simulated by this test',
    }),
  )
} finally {
  await db.close()
}
