import assert from 'node:assert/strict'
import { createCipheriv, createHash, randomBytes } from 'node:crypto'
import { readdir, readFile, writeFile, rename } from 'node:fs/promises'
import { resolve, relative, isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Entry } from '@napi-rs/keyring'
import { createClient } from '@supabase/supabase-js'
import { query, apiKeys, projectUrl, assertFreeProject } from './management.mjs'
import { readBackup } from './backup.mjs'
import { projectPath } from '../shared/paths.mjs'

export function redactPhotos(backup, paths, now = new Date().toISOString()) {
  const removed = new Set([...(backup.deletedPhotoPaths || []), ...paths])
  backup.deletedPhotoPaths = [...removed]
  backup.photos = backup.photos.filter((p) => !removed.has(p.path))
  backup.state.objects = backup.state.objects.filter((o) => !removed.has(o.name))
  for (const row of backup.state.tables.submissions)
    if (removed.has(row.proof_path) && 'proof_deleted_at' in row) {
      row.proof_deleted_at ||= now
      row.proof_delete_pending = false
    }
  return backup
}

async function scrubBackups(paths) {
  const root = resolve(projectPath('artifacts/supabase-backups'))
  let count = 0
  for (const name of await readdir(root)) {
    if (!/^[a-z0-9]+-\d+\.json$/.test(name)) continue
    const file = resolve(root, name),
      rel = relative(root, file)
    assert.ok(rel && !rel.startsWith('..') && !isAbsolute(rel))
    const envelope = JSON.parse(await readFile(file, 'utf8'))
    const backup = await readBackup(file)
    if (!backup.photos.some((p) => paths.includes(p.path))) continue
    const bytes = Buffer.from(JSON.stringify(redactPhotos(backup, paths)))
    const key = Buffer.from(
      new Entry('RCY encrypted backups', envelope.keyId).getPassword(),
      'base64',
    )
    const iv = randomBytes(12),
      cipher = createCipheriv('aes-256-gcm', key, iv)
    const data = Buffer.concat([cipher.update(bytes), cipher.final()])
    const next = {
      ...envelope,
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      sha256: createHash('sha256').update(bytes).digest('hex'),
      data: data.toString('base64'),
    }
    const temporary = file + '.pending'
    await writeFile(temporary, JSON.stringify(next))
    await readBackup(temporary) // Validate authentication and digest before replacing ciphertext.
    await rename(temporary, file)
    count++
  }
  return count
}

export async function expirePhotos(apply = false) {
  await assertFreeProject()
  const policy = (await query('select enabled,delete_after from rcy.photo_policy where id'))[0]
  if (!policy.enabled || !policy.delete_after) {
    console.log('Photo deletion disabled: an agreed retention date is required.')
    return
  }
  const { service } = await apiKeys()
  const client = createClient(projectUrl, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const result = await client.rpc('rcy_photo_expiry', { p_apply: apply })
  if (result.error) throw new Error('Cannot select photo expiry batch')
  if (!apply) {
    console.log(JSON.stringify({ apply: false, eligible: result.data.length }))
    return
  }
  for (const photo of result.data) {
    assert.match(photo.path, /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/)
    const removed = await client.storage.from('rcy-proofs').remove([photo.path])
    if (removed.error) throw new Error('Photo removal pending; retry the same command')
    const confirmed = await client.rpc('rcy_photo_expired', { p_submission: photo.id })
    if (confirmed.error || !confirmed.data) throw new Error('Photo removal could not be confirmed')
  }
  // Revisit all tombstones, including a prior run interrupted after Storage deletion.
  const tombstones = await query(
    'select proof_path from rcy.submissions where proof_deleted_at is not null',
  )
  const rewritten = await scrubBackups(tombstones.map((p) => p.proof_path))
  console.log(JSON.stringify({ deleted: result.data.length, backupsRedacted: rewritten }))
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await expirePhotos(process.argv.includes('--apply'))
