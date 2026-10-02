import assert from 'node:assert/strict'
import { randomBytes, createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'vite'
import { createClient } from '@supabase/supabase-js'
import {
  apiKeys,
  assertFreeProject,
  management,
  projectRef,
  projectUrl,
  query,
} from './management.mjs'
import { projectPath, projectRoot } from '../shared/paths.mjs'

const mode = process.argv[2]
assert.ok(
  ['schema', 'account', 'environment', 'secret'].includes(mode),
  'Choose schema, account, environment, or secret',
)
const status = await assertFreeProject()
await mkdir(projectPath('artifacts/free-deployment'), { recursive: true })
await writeFile(
  projectPath('artifacts/free-deployment/project.json'),
  JSON.stringify(status, null, 2),
)
const quote = (value) => `'${String(value).replaceAll("'", "''")}'`

if (mode === 'schema') {
  const inspection = await query(
    "select jsonb_build_object('tables',(select count(*) from information_schema.tables where table_schema in ('public','rcy')),'buckets',(select count(*) from storage.buckets),'users',(select count(*) from auth.users)) as state",
  )
  assert.deepEqual(
    inspection[0].state,
    { tables: 0, buckets: 0, users: 0 },
    'Project changed: inspect existing data before initialization',
  )
  const sql = await readFile(projectPath('supabase/migrations/202609170001_rcy.sql'), 'utf8')
  const server = await createServer({
    root: projectRoot,
    server: { middlewareMode: true },
    appType: 'custom',
  })
  let seeds
  try {
    const { mockTeams, mockMissions } = await server.ssrLoadModule('/src/data/mockData.ts')
    seeds = `insert into rcy.teams(id,name) values ${mockTeams.map((t) => `(${quote(t.id)},${quote(t.name)})`).join(',')};\n`
    seeds += `insert into rcy.missions(id,title,description,base_point,category) values ${mockMissions.map((m) => `(${quote(m.id)},${quote(m.title)},${quote(m.description)},${m.basePoint},${quote(m.category)})`).join(',')};`
  } finally {
    await server.close()
  }
  await query(`begin;\n${sql}\n${seeds}\ncommit;`)
  await writeFile(
    projectPath('artifacts/free-deployment/schema.json'),
    JSON.stringify(
      {
        appliedAt: new Date().toISOString(),
        sha256: createHash('sha256').update(sql).digest('hex'),
      },
      null,
      2,
    ),
  )
  console.log(
    'RCY schema, private photo bucket, 6 teams and 31 missions initialized. No sample submissions.',
  )
}
if (mode === 'environment') {
  const { anon } = await apiKeys()
  await writeFile(
    projectPath('.env.supabase.local'),
    `VITE_REPOSITORY=supabase\nVITE_SUPABASE_URL=${projectUrl}\nVITE_SUPABASE_ANON_KEY=${anon}\n`,
  )
  console.log('Public project configuration saved to ignored .env.supabase.local.')
}
if (mode === 'secret') {
  const existing = await management(`projects/${projectRef}/secrets`)
  if (!existing.some((secret) => secret.name === 'RCY_RATE_SALT')) {
    await management(`projects/${projectRef}/secrets`, {
      method: 'POST',
      body: [{ name: 'RCY_RATE_SALT', value: randomBytes(32).toString('hex') }],
    })
  }
  console.log('Server rate-limit secret configured; existing secret preserved.')
}
if (mode === 'account') {
  await management(`projects/${projectRef}/config/auth`, {
    method: 'PATCH',
    body: {
      disable_signup: true,
      external_anonymous_users_enabled: false,
      external_email_enabled: true,
      site_url: 'https://rcy-proj.web.app',
    },
  })
  const { service } = await apiKeys()
  const client = createClient(projectUrl, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await client.auth.admin.listUsers({ page: 1, perPage: 1000 })
  if (error) throw new Error('Cannot inspect administrator accounts')
  const existing = data.users.find((user) => user.email === 'admin@admins.rcy.invalid')
  if (existing) {
    const roles = await query(
      `select user_id from rcy.admins where user_id=${quote(existing.id)}::uuid and enabled`,
    )
    assert.equal(
      roles.length,
      1,
      'Existing account has no RCY administrator role; inspect before granting',
    )
    console.log('Existing administrator preserved.')
  } else {
    assert.equal(data.users.length, 0, 'Unexpected accounts: inspect before creating administrator')
    const password = `Rcy!${randomBytes(18).toString('base64url')}`
    // Save before creation so interrupted provisioning never loses the generated credential.
    await writeFile(
      projectPath('artifacts/free-deployment/admin.local.json'),
      JSON.stringify(
        { username: 'admin', password, loginUrl: 'https://rcy-proj.web.app/#/admin/login' },
        null,
        2,
      ),
      { flag: 'wx' },
    )
    const result = await client.auth.admin.createUser({
      email: 'admin@admins.rcy.invalid',
      password,
      email_confirm: true,
    })
    if (result.error || !result.data.user)
      throw new Error('Administrator creation failed; saved credential retained locally')
    await query(
      `insert into rcy.admins(user_id,username) values(${quote(result.data.user.id)}::uuid,'admin')`,
    )
    console.log(
      'Administrator created. Password is only in artifacts/free-deployment/admin.local.json.',
    )
  }
}
