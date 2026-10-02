import assert from 'node:assert/strict'
import { randomBytes, createCipheriv, createDecipheriv, createHash } from 'node:crypto'
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises'
import { Entry } from '@napi-rs/keyring'
import { createClient } from '@supabase/supabase-js'
import { projectPath } from '../shared/paths.mjs'
import { query, assertFreeProject, apiKeys, projectRef, projectUrl } from './management.mjs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const quote = (value) => `'${value.replaceAll("'", "''")}'`
const identifier = (value) => `"${value.replaceAll('"', '""')}"`

export async function snapshot() {
  const tables = await query(
    "select tablename from pg_tables where schemaname='rcy' order by tablename",
  )
  const pairs = tables.map(
    ({ tablename }) =>
      `${quote(tablename)},(select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb) from rcy.${identifier(tablename)} t)`,
  )
  return (
    await query(`select jsonb_build_object(
    'tables',jsonb_build_object(${pairs.join(',')}),
    'authUsers',(select coalesce(jsonb_agg(to_jsonb(u)),'[]'::jsonb) from auth.users u join rcy.admins a on a.user_id=u.id),
    'authIdentities',(select coalesce(jsonb_agg(to_jsonb(i)),'[]'::jsonb) from auth.identities i join rcy.admins a on a.user_id=i.user_id),
    'objects',(select coalesce(jsonb_agg(to_jsonb(o) order by name),'[]'::jsonb) from storage.objects o where bucket_id='rcy-proofs')
  ) as data`)
  )[0].data
}

export async function readBackup(path) {
  const envelope = JSON.parse(await readFile(path, 'utf8'))
  assert.equal(envelope.projectRef, projectRef)
  const key = new Entry('RCY encrypted backups', envelope.keyId).getPassword()
  assert.ok(key, 'Backup key is required from the Windows credential store')
  const decipher = createDecipheriv(
    'aes-256-gcm',
    Buffer.from(key, 'base64'),
    Buffer.from(envelope.iv, 'base64'),
  )
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'))
  const data = Buffer.concat([
    decipher.update(Buffer.from(envelope.data, 'base64')),
    decipher.final(),
  ])
  assert.equal(digest(data), envelope.sha256)
  return JSON.parse(data.toString('utf8'))
}

export async function backup() {
  await assertFreeProject()
  const state = await snapshot()
  assert.ok(
    !state.tables.submissions.some((s) => s.proof_delete_pending),
    'Finish pending photo deletion before taking a backup',
  )
  const { service } = await apiKeys()
  const client = createClient(projectUrl, service, { auth: { persistSession: false } })
  const photos = []
  for (const object of state.objects) {
    const result = await client.storage.from('rcy-proofs').download(object.name)
    if (result.error) throw new Error('A photo could not be backed up; reset/deployment is blocked')
    const bytes = Buffer.from(await result.data.arrayBuffer())
    photos.push({ path: object.name, bytes: bytes.toString('base64'), sha256: digest(bytes) })
  }
  // Refuse a moving snapshot. The catalog reset also checks the snapshot inside its transaction.
  assert.equal(
    digest(JSON.stringify(await snapshot())),
    digest(JSON.stringify(state)),
    'Data changed during backup; retry when submissions are paused',
  )
  const migrations = []
  for (const name of (await readdir(projectPath('supabase/migrations')))
    .filter((n) => n.endsWith('.sql'))
    .sort()) {
    const sql = await readFile(projectPath('supabase/migrations', name), 'utf8')
    migrations.push({ name, sql, sha256: digest(sql) })
  }
  const historyExists = (
    await query("select to_regclass('supabase_migrations.schema_migrations')::text as name")
  )[0].name
  const history = historyExists
    ? await query('select * from supabase_migrations.schema_migrations order by version')
    : []
  const data = {
    format: 1,
    projectRef,
    createdAt: new Date().toISOString(),
    state,
    photos,
    migrations,
    history,
  }
  const bytes = Buffer.from(JSON.stringify(data))
  const key = randomBytes(32)
  const keyId = `${projectRef}-${Date.now()}`
  new Entry('RCY encrypted backups', keyId).setPassword(key.toString('base64'))
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(bytes), cipher.final()])
  const path = projectPath('artifacts/supabase-backups', `${keyId}.json`)
  await mkdir(projectPath('artifacts/supabase-backups'), { recursive: true })
  await writeFile(
    path,
    JSON.stringify({
      format: 1,
      projectRef,
      keyId,
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      sha256: digest(bytes),
      data: encrypted.toString('base64'),
    }),
    { flag: 'wx' },
  )
  const restored = await readBackup(path)
  assert.ok(
    JSON.stringify(restored) === JSON.stringify(data),
    'Backup round-trip verification failed',
  )
  for (const photo of restored.photos)
    assert.equal(digest(Buffer.from(photo.bytes, 'base64')), photo.sha256)
  console.log(
    JSON.stringify({
      backup: path,
      teams: state.tables.teams.length,
      missions: state.tables.missions.length,
      submissions: state.tables.submissions.length,
      photos: photos.length,
      verifiedEncryption: true,
    }),
  )
  return path
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await backup()
