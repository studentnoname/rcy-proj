import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

test('PostgreSQL permissions, scoring, upload idempotency and budgets', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema storage;
      create table auth.users(id uuid primary key,banned_until timestamptz);
      create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,created_at timestamptz default now());
      create table auth.mfa_factors(id uuid primary key default gen_random_uuid(),user_id uuid,status text);
      create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function auth.jwt() returns jsonb language sql as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
      grant usage on schema auth,storage to anon,authenticated,service_role;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
      alter table storage.objects enable row level security;
      grant all on storage.objects to anon,authenticated,service_role;
      create policy existing_broad_policy on storage.objects for all to anon,authenticated using(true) with check(true);
    `)
    await db.exec(
      await readFile(
        new URL('../../supabase/migrations/202609170001_rcy.sql', import.meta.url),
        'utf8',
      ),
    )
    await db.exec(`
      insert into rcy.teams values('team01','친바 1조');
      insert into rcy.missions values('sports','스포츠','설명',3,'활동형');
      insert into auth.users values('00000000-0000-4000-8000-000000000001',null);
      insert into auth.sessions(id,user_id,not_after) values('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001',null);
      insert into rcy.admins values('00000000-0000-4000-8000-000000000001','admin',true);
    `)
    const value = async (sql, params = []) => (await db.query(sql, params)).rows[0]?.v
    const role = async (name) => db.exec(`reset role; set role ${name}`)
    await role('anon')
    assert.equal((await value('select public.rcy_catalog() v')).teams.length, 1)
    assert.deepEqual((await value('select public.rcy_public_snapshot() v')).submissions, [])
    await assert.rejects(db.query('select * from rcy.submissions'), /permission denied/)
    await assert.rejects(db.query('select public.rcy_review_queue()'), /permission denied/)
    await assert.rejects(db.query("select public.rcy_attempt(repeat('a',64))"), /permission denied/)
    await assert.rejects(
      db.query("insert into storage.objects(bucket_id,name) values('rcy-proofs','forged.jpg')"),
      /row-level security/,
    )
    await role('service_role')
    const begin = (id, hash = 'a'.repeat(64)) =>
      value('select public.rcy_begin_upload($1,$2,$3,1000,$4,$5,$6) v', [
        id,
        hash,
        'b'.repeat(64),
        'team01',
        'sports',
        'PRIVATE NOTE',
      ])
    const submissions = []
    for (let i = 0; i < 3; i++) {
      const id = `request_number_000${i}`
      const claim = await begin(id)
      assert.ok(claim.path.endsWith('.jpg'))
      await assert.rejects(begin(id), /처리 중/)
      await assert.rejects(begin(id, 'c'.repeat(64)), /다른 내용/)
      await assert.rejects(
        value('select public.rcy_commit_upload($1,$2) v', [id, claim.owner]),
        /저장되지/,
      )
      await db.query("insert into storage.objects(bucket_id,name) values('rcy-proofs',$1)", [
        claim.path,
      ])
      const submission = await value('select public.rcy_commit_upload($1,$2) v', [id, claim.owner])
      assert.equal(submission.status, 'pending')
      assert.equal(submission.awardedPoint, undefined)
      assert.deepEqual((await begin(id)).submission, submission)
      assert.deepEqual(
        await value('select public.rcy_commit_upload($1,$2) v', [id, claim.owner]),
        submission,
      )
      submissions.push(submission)
    }
    await role('anon')
    assert.equal(await value('select count(*)::int v from storage.objects'), 0)
    const snapshot = await value('select public.rcy_public_snapshot() v')
    assert.equal(snapshot.submissions.length, 3)
    assert.ok(!JSON.stringify(snapshot).includes('PRIVATE'))
    assert.ok(!JSON.stringify(snapshot).includes('.jpg'))
    assert.deepEqual(await value('select public.rcy_public_snapshot($1) v', [snapshot.version]), {
      version: snapshot.version,
    })
    await role('authenticated')
    await assert.rejects(value('select public.rcy_review_queue() v'), /관리자 로그인/)
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [
        '00000000-0000-4000-8000-000000000001',
        JSON.stringify({ session_id: '00000000-0000-4000-8000-000000000002' }),
      ],
    )
    assert.equal((await value('select public.rcy_admin_session() v')).username, 'admin')
    assert.equal((await value('select public.rcy_review_queue() v'))[0].note, 'PRIVATE NOTE')
    assert.equal(await value('select count(*)::int v from storage.objects'), 3)
    const review = (id, action, reason = '') =>
      value('select public.rcy_review($1,$2,$3) v', [id, action, reason])
    assert.equal((await review(submissions[0].id, 'approve')).awardedPoint, 3)
    assert.equal((await review(submissions[1].id, 'approve')).awardedPoint, 1)
    await assert.rejects(review(submissions[2].id, 'reject'), /반려 사유/)
    assert.equal(
      (await review(submissions[2].id, 'reject', '사진 확인 필요')).awardedPoint,
      undefined,
    )
    await assert.rejects(review(submissions[0].id, 'approve'), /이미 심사/)
    await assert.rejects(
      db.query('update rcy.submissions set awarded_point=5'),
      /permission denied/,
    )
    assert.equal(
      (await db.query("delete from storage.objects where bucket_id='rcy-proofs' returning *")).rows
        .length,
      0,
    )
    await role('postgres')
    assert.equal(await value('select sum(awarded_point)::int v from rcy.submissions'), 4)
    assert.equal(await value('select count(*)::int v from rcy.review_audit'), 3)
    await assert.rejects(
      db.query("update rcy.submissions set awarded_point=null where status='approved'"),
      /check constraint/,
    )
    await db.exec('update rcy.admins set enabled=false')
    await role('authenticated')
    assert.equal(await value('select public.rcy_is_admin() v'), false)
    assert.equal(await value('select count(*)::int v from storage.objects'), 0)
    await role('postgres')
    await db.exec('update rcy.admins set enabled=true; delete from auth.sessions')
    await role('authenticated')
    assert.equal(await value('select public.rcy_is_admin() v'), false)
    await role('postgres')
    await db.exec("update rcy.limits set count=4000 where key='event'")
    await role('service_role')
    await assert.rejects(begin('request_number_9999'), (e) => e.code === 'P0429')
    assert.equal(await value("select count::int v from rcy.limits where key='event'"), 4000)
  } finally {
    await db.close()
  }
})
