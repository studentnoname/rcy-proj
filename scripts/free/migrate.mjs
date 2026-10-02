import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { query, assertFreeProject } from './management.mjs'
import { projectPath } from '../shared/paths.mjs'
import { postgres } from '../test/postgres.mjs'
import { readBackup } from './backup.mjs'

const quote = (value) => `'${value.replaceAll("'", "''")}'`
const hash = (value) => createHash('sha256').update(value).digest('hex')
const files = (await readdir(projectPath('supabase/migrations')))
  .filter((n) => /^\d+_[\w]+\.sql$/.test(n))
  .sort()
const apply = process.argv.includes('--apply')
await assertFreeProject()
if (apply) {
  const backup = await readBackup(process.argv[process.argv.indexOf('--backup') + 1])
  assert.ok(
    Date.now() - Date.parse(backup.createdAt) < 6 * 3600_000,
    'Create a fresh backup before applying migrations',
  )
}
const exists = (
  await query("select to_regclass('supabase_migrations.schema_migrations')::text name")
)[0].name
let history = exists
  ? await query(
      'select version,statements from supabase_migrations.schema_migrations order by version',
    )
  : []
if (!exists) {
  // Baseline only after comparing deployed function definitions and table constraints.
  const inventory = `select 'function' kind,n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' name,pg_get_functiondef(p.oid) definition
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='rcy' or (n.nspname='public' and left(p.proname,4)='rcy_')
    union all select 'constraint',c.conrelid::regclass::text||'.'||c.conname,pg_get_constraintdef(c.oid) from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname='rcy' and c.contype<>'n'
    union all select 'column',a.attrelid::regclass::text||'.'||a.attname,format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull::text
      from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='rcy' and c.relkind='r' and a.attnum>0 and not a.attisdropped
    union all select 'rls',c.oid::regclass::text,c.relrowsecurity::text from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='rcy' and c.relkind='r' order by kind,name`
  const local = await postgres({ initialOnly: true })
  try {
    const normalize = (rows) =>
      rows.map((r) => ({ ...r, definition: r.definition.replace(/\s+/g, ' ').trim() }))
    const remote = normalize(await query(inventory))
    const expected = normalize((await local.query(inventory)).rows)
    const differences = [
      ...new Set([...remote, ...expected].map((r) => `${r.kind}:${r.name}`)),
    ].filter(
      (key) =>
        JSON.stringify(remote.find((r) => `${r.kind}:${r.name}` === key)) !==
        JSON.stringify(expected.find((r) => `${r.kind}:${r.name}` === key)),
    )
    assert.equal(
      differences.length,
      0,
      `Remote schema differs; automatic baseline refused: ${differences.join(', ')}`,
    )
  } finally {
    await local.close()
  }
  const initial = await readFile(projectPath('supabase/migrations', files[0]), 'utf8')
  const [version, ...name] = files[0].replace('.sql', '').split('_')
  console.log(`Verified initial schema: ${version}`)
  if (apply) {
    await query(`begin; create schema if not exists supabase_migrations;
      create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
      insert into supabase_migrations.schema_migrations values(${quote(version)},array[${quote(initial)}],${quote(name.join('_'))}); commit;`)
  }
  history = [{ version, statements: [initial] }]
}
for (const name of files) {
  const [version, ...parts] = name.replace('.sql', '').split('_')
  const sql = await readFile(projectPath('supabase/migrations', name), 'utf8')
  const applied = history.find((item) => item.version === version)
  if (applied) {
    assert.equal(
      hash(applied.statements.join('\n')),
      hash(sql),
      `Applied migration was edited: ${name}`,
    )
    continue
  }
  console.log(`${apply ? 'Applying' : 'Pending'}: ${name}`)
  if (apply)
    await query(`begin; select pg_advisory_xact_lock(73109211); ${sql}
    insert into supabase_migrations.schema_migrations(version,statements,name) values(${quote(version)},array[${quote(sql)}],${quote(parts.join('_'))}); commit;`)
}
console.log(
  apply ? 'Database migration history synchronized.' : 'Read-only migration check complete.',
)
