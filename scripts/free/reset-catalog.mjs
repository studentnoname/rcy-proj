import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { query, assertFreeProject } from './management.mjs'
import { snapshot, readBackup } from './backup.mjs'
import { projectPath } from '../shared/paths.mjs'

const quote = (value) =>
  value === null || value === undefined
    ? 'null'
    : typeof value === 'string'
      ? `'${value.replaceAll("'", "''")}'`
      : String(value)
const catalog = JSON.parse(await readFile(projectPath('src/data/missions.json'), 'utf8'))
const categories = new Set(['활동형', '교류형', 'RCY 연계형', '봉사형', '외부활동형'])
assert.equal(new Set(catalog.map((m) => m.id)).size, catalog.length)
for (const mission of catalog) {
  assert.match(mission.id, /^[a-z0-9_-]+$/)
  assert.ok(categories.has(mission.category))
  assert.ok(
    mission.enabled
      ? Number.isInteger(mission.basePoint) && mission.basePoint >= 1 && mission.basePoint <= 30
      : mission.basePoint === null,
  )
  assert.ok(
    Number.isInteger(mission.repeatPoint) && mission.repeatPoint >= 1 && mission.repeatPoint <= 30,
  )
}
await assertFreeProject()
const current = await snapshot()
console.log(
  JSON.stringify({
    oldMissions: current.tables.missions.length,
    oldSubmissions: current.tables.submissions.length,
    oldPhotos: current.objects.length,
    newMissions: catalog.length,
    enabled: catalog.filter((m) => m.enabled).length,
    pendingRules: catalog.filter((m) => !m.enabled).map((m) => m.title),
  }),
)
if (process.argv.includes('--apply')) {
  assert.equal(
    current.tables.submissions.length,
    0,
    'Catalog replacement requires no activity records',
  )
  assert.equal(
    current.tables.upload_requests.length,
    0,
    'Catalog replacement requires no upload requests',
  )
  assert.equal(current.objects.length, 0, 'Catalog replacement requires no photos')
  const backupPath = process.argv[process.argv.indexOf('--backup') + 1]
  assert.ok(backupPath && backupPath !== '--apply', 'A verified backup is required')
  const backup = await readBackup(backupPath)
  assert.ok(
    Date.now() - Date.parse(backup.createdAt) < 3600_000,
    'Create a fresh backup before reset',
  )
  assert.ok(
    JSON.stringify(current) === JSON.stringify(backup.state),
    'Data changed since backup; reset refused',
  )
  const signature = `md5(jsonb_build_object(
    'submissions',(select coalesce(jsonb_agg(to_jsonb(s) order by id),'[]'::jsonb) from rcy.submissions s),
    'requests',(select coalesce(jsonb_agg(to_jsonb(r) order by request_id),'[]'::jsonb) from rcy.upload_requests r),
    'missions',(select coalesce(jsonb_agg(to_jsonb(m) order by id),'[]'::jsonb) from rcy.missions m),
    'photos',(select coalesce(jsonb_agg(to_jsonb(o) order by name),'[]'::jsonb) from storage.objects o where bucket_id='rcy-proofs')
  )::text)`
  const expected = (await query(`select ${signature} as value`))[0].value
  assert.ok(
    JSON.stringify(await snapshot()) === JSON.stringify(backup.state),
    'Data changed during reset preparation; reset refused',
  )
  const rows = catalog
    .map((m) =>
      [
        m.id,
        m.title,
        m.description,
        m.basePoint,
        m.category,
        m.enabled,
        m.sortOrder,
        m.repeatPoint,
        !!m.oneTime,
        m.dailyLimit,
        m.categoryDailyLimit,
      ]
        .map(quote)
        .join(','),
    )
    .map((s) => '(' + s + ')')
    .join(',')
  await query(`begin;
    lock table rcy.upload_requests,rcy.teams,rcy.submissions,rcy.review_audit,rcy.missions in access exclusive mode;
    do $$ begin
      if ${signature}<>${quote(expected)} then raise exception 'Data changed during reset preparation'; end if;
      if exists(select 1 from rcy.upload_requests) or exists(select 1 from rcy.submissions) then raise exception 'Catalog replacement requires an empty event'; end if;
    end $$;
    delete from rcy.missions;
    insert into rcy.missions(id,title,description,base_point,category,enabled,sort_order,repeat_point,one_time,daily_limit,category_daily_limit) values ${rows};
    update rcy.public_state set epoch=gen_random_uuid(),version=gen_random_uuid(); commit;`)
  const after = await snapshot()
  assert.equal(after.tables.submissions.length, 0)
  assert.equal(after.objects.length, 0)
  assert.equal(after.tables.missions.length, catalog.length)
  assert.deepEqual(after.tables.admins, current.tables.admins)
  const report = {
    at: new Date().toISOString(),
    missions: catalog.length,
    enabled: catalog.filter((m) => m.enabled).length,
    submissions: 0,
    photos: 0,
    backup: backupPath,
  }
  await mkdir(projectPath('artifacts/catalog-update'), { recursive: true })
  await writeFile(
    projectPath('artifacts/catalog-update/reset.json'),
    JSON.stringify(report, null, 2),
  )
  console.log(
    'Only the mission catalog was replaced. Activity records were already empty. Other tables and photos were preserved.',
  )
}
