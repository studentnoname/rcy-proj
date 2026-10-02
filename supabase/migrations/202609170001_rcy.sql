-- RCY owns only this schema, its prefixed RPCs, and the rcy-proofs bucket.
-- Inspect an existing project before applying. A name collision fails instead of replacing data.
do $$ begin
  if exists(select 1 from pg_proc where pronamespace='public'::regnamespace and left(proname,4)='rcy_') then
    raise exception 'Existing RCY functions found; inspect before applying this migration.';
  end if;
end $$;
create schema rcy;
revoke all on schema rcy from public, anon, authenticated;
grant usage on schema rcy to service_role;

create table rcy.teams (id text primary key, name text not null);
create table rcy.missions (
  id text primary key, title text not null, description text not null,
  base_point integer not null check (base_point between 1 and 5),
  category text not null
);
create table rcy.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique, enabled boolean not null default true
);
create table rcy.submissions (
  id uuid primary key default gen_random_uuid(),
  team_id text not null references rcy.teams(id),
  mission_id text not null references rcy.missions(id),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  note text not null default '' check (length(note) <= 1000),
  proof_path text not null unique, submitted_at timestamptz not null default now(),
  reviewed_at timestamptz, reviewed_by uuid,
  rejection_reason text, awarded_point integer,
  check ((status = 'approved' and awarded_point is not null and awarded_point between 1 and 5) or (status <> 'approved' and awarded_point is null)),
  check ((status = 'pending' and reviewed_at is null and reviewed_by is null) or (status <> 'pending' and reviewed_at is not null and reviewed_by is not null)),
  check (status <> 'rejected' or (rejection_reason is not null and length(trim(rejection_reason)) between 1 and 300))
);
create index rcy_approved_lookup on rcy.submissions(team_id, mission_id) where status = 'approved';
create index rcy_pending_queue on rcy.submissions(submitted_at) where status = 'pending';
create table rcy.review_audit (
  id uuid primary key default gen_random_uuid(), submission_id uuid not null references rcy.submissions(id),
  reviewer_id uuid not null, action text not null, reason text,
  awarded_point integer, created_at timestamptz not null default now()
);
create table rcy.public_state (id boolean primary key default true check (id), version uuid not null default gen_random_uuid());
insert into rcy.public_state(id) values (true);
create table rcy.limits (
  key text primary key, count bigint not null, bytes bigint not null, expires_at timestamptz not null
);
create index rcy_limit_expiry on rcy.limits(expires_at);
create table rcy.upload_requests (
  request_id text primary key, fingerprint text not null,
  submission_id uuid not null default gen_random_uuid(), owner uuid not null default gen_random_uuid(),
  team_id text not null references rcy.teams(id), mission_id text not null references rcy.missions(id),
  note text not null, object_path text not null, lease_until timestamptz not null,
  completed boolean not null default false
);

do $$ declare t text; begin
  foreach t in array array['teams','missions','admins','submissions','review_audit','public_state','limits','upload_requests'] loop
    execute format('alter table rcy.%I enable row level security', t);
    execute format('revoke all on rcy.%I from public, anon, authenticated', t);
    execute format('grant all on rcy.%I to service_role', t);
  end loop;
end $$;

create function rcy.public_submission(s rcy.submissions) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id',s.id,'teamId',s.team_id,'missionId',s.mission_id,'status',s.status,
    'submittedAt',s.submitted_at,'reviewedAt',s.reviewed_at,'awardedPoint',s.awarded_point
  ));
$$;
create function rcy.changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin update rcy.public_state set version = gen_random_uuid() where id; return null; end;
$$;
create trigger rcy_submission_changed after insert or update or delete on rcy.submissions
for each statement execute function rcy.changed();

create function public.rcy_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from rcy.admins a join auth.users u on u.id = a.user_id
    join auth.sessions s on s.user_id = a.user_id
    where a.user_id = auth.uid() and a.enabled
      and (u.banned_until is null or u.banned_until <= now())
      and s.id::text = (auth.jwt()->>'session_id')
      and (s.not_after is null or s.not_after > now())
  );
$$;
create function public.rcy_admin_session() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id',user_id,'username',username)
  from rcy.admins where user_id = auth.uid() and public.rcy_is_admin();
$$;
create function public.rcy_catalog() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'teams',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by id),'[]'::jsonb) from rcy.teams),
    'missions',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'description',description,'basePoint',base_point,'repeatPoint',1,'category',category) order by id),'[]'::jsonb) from rcy.missions)
  );
$$;
create function public.rcy_public_snapshot(known_version text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when version::text = known_version then jsonb_build_object('version',version)
    else jsonb_build_object('version',version,'submissions',
      (select coalesce(jsonb_agg(rcy.public_submission(s) order by s.submitted_at,s.id),'[]'::jsonb) from rcy.submissions s)) end
  from rcy.public_state where id;
$$;
create function public.rcy_review_queue() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.rcy_is_admin() then raise insufficient_privilege using message = '관리자 로그인이 필요합니다.'; end if;
  return (select coalesce(jsonb_agg(rcy.public_submission(s) || jsonb_build_object('note',s.note,'hasProof',true) order by s.submitted_at,s.id),'[]'::jsonb) from rcy.submissions s where status = 'pending');
end;
$$;
create function public.rcy_proof_path(p_submission_id uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare result text;
begin
  if not public.rcy_is_admin() then raise insufficient_privilege using message = '관리자 로그인이 필요합니다.'; end if;
  select proof_path into strict result from rcy.submissions where id = p_submission_id;
  return result;
end;
$$;
create function public.rcy_review(p_submission_id uuid,p_action text,p_reason text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s rcy.submissions; points integer; target_team text;
begin
  if not public.rcy_is_admin() then raise insufficient_privilege using message = '관리자 로그인이 필요합니다.'; end if;
  if p_action not in ('approve','reject') or p_action is null then raise exception '심사 동작을 확인해 주세요.'; end if;
  if p_action = 'reject' and (p_reason is null or length(trim(p_reason)) not between 1 and 300) then raise exception '반려 사유를 1~300자로 입력해 주세요.'; end if;
  select team_id into strict target_team from rcy.submissions where id = p_submission_id;
  -- Serialize approvals for a team, then read the latest committed submission history.
  perform 1 from rcy.teams where id = target_team for update;
  select * into strict s from rcy.submissions where id = p_submission_id for update;
  if s.status <> 'pending' then raise exception '이미 심사한 인증입니다.'; end if;
  if p_action = 'approve' then
    if exists (select 1 from rcy.submissions where team_id = s.team_id and mission_id = s.mission_id and status = 'approved') then points := 1;
    else select base_point into strict points from rcy.missions where id = s.mission_id; end if;
  end if;
  update rcy.submissions set status = case when p_action = 'approve' then 'approved' else 'rejected' end,
    awarded_point = points, reviewed_at = now(), reviewed_by = auth.uid(),
    rejection_reason = case when p_action = 'reject' then trim(p_reason) else null end
    where id = s.id returning * into s;
  insert into rcy.review_audit(submission_id,reviewer_id,action,reason,awarded_point)
    values(s.id,auth.uid(),p_action,s.rejection_reason,points);
  return rcy.public_submission(s);
end;
$$;

-- Only the Edge Function service role may reserve budgets or create pending records.
create function rcy.consume(k text,n bigint,b bigint,max_n bigint,max_b bigint,expiry timestamptz) returns void
language plpgsql set search_path = '' as $$
declare current_count bigint; current_bytes bigint;
begin
  insert into rcy.limits(key,count,bytes,expires_at) values(k,n,b,expiry)
    on conflict(key) do update set
      count = case when rcy.limits.expires_at <= now() then n else rcy.limits.count + n end,
      bytes = case when rcy.limits.expires_at <= now() then b else rcy.limits.bytes + b end,
      expires_at = case when rcy.limits.expires_at <= now() then expiry else rcy.limits.expires_at end
    returning count,bytes into current_count,current_bytes;
  if current_count > max_n or current_bytes > max_b then raise exception using errcode = 'P0429', message = '제출 한도에 도달했어요. 잠시 후 다시 시도하거나 관리자에게 알려주세요.'; end if;
end;
$$;
create function public.rcy_attempt(p_ip_hash text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then raise exception '잘못된 요청입니다.'; end if;
  perform rcy.consume('minute:'||p_ip_hash,1,0,240,0,date_trunc('minute',now())+interval '1 minute');
end;
$$;
create function public.rcy_begin_upload(p_request_id text,p_fingerprint text,p_ip_hash text,p_bytes integer,p_team_id text,p_mission_id text,p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare claim rcy.upload_requests; day_end timestamptz := date_trunc('day',now() at time zone 'UTC') at time zone 'UTC' + interval '1 day';
begin
  if p_request_id is null or p_request_id !~ '^[A-Za-z0-9_-]{16,80}$' or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$'
    or p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' or p_bytes is null or p_bytes not between 1 and 327680
    or p_note is null or length(p_note)>1000 then raise exception '제출 내용을 확인해 주세요.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('rcy-upload:'||p_request_id,0));
  select * into claim from rcy.upload_requests where request_id = p_request_id for update;
  if found then
    if claim.fingerprint <> p_fingerprint then raise exception '다른 내용으로 사용된 요청입니다.'; end if;
    if claim.completed then return jsonb_build_object('submission',(select rcy.public_submission(s) from rcy.submissions s where s.id = claim.submission_id)); end if;
    if claim.lease_until > now() then raise exception using errcode = 'P0409', message = '같은 인증을 처리 중이에요. 잠시 후 다시 시도해 주세요.'; end if;
  end if;
  if not exists(select 1 from rcy.teams where id=p_team_id) or not exists(select 1 from rcy.missions where id=p_mission_id) then raise exception '조와 미션을 확인해 주세요.'; end if;
  perform rcy.consume('day-ip:'||p_ip_hash,1,p_bytes,600,104857600,day_end);
  perform rcy.consume('day-team:'||p_team_id,1,p_bytes,200,52428800,day_end);
  perform rcy.consume('event',1,p_bytes,4000,786432000,'9999-01-01'::timestamptz);
  claim.request_id := p_request_id; claim.fingerprint := p_fingerprint;
  claim.submission_id := coalesce(claim.submission_id,gen_random_uuid()); claim.owner := gen_random_uuid();
  claim.team_id := p_team_id; claim.mission_id := p_mission_id; claim.note := p_note;
  claim.object_path := claim.submission_id::text||'/'||claim.owner::text||'.jpg';
  claim.lease_until := now()+interval '2 minutes'; claim.completed := false;
  insert into rcy.upload_requests values(claim.*) on conflict(request_id) do update
    set owner=claim.owner,object_path=claim.object_path,lease_until=claim.lease_until;
  return jsonb_build_object('owner',claim.owner,'path',claim.object_path);
end;
$$;
create function public.rcy_commit_upload(p_request_id text,p_owner uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare claim rcy.upload_requests; s rcy.submissions;
begin
  select * into strict claim from rcy.upload_requests where request_id=p_request_id for update;
  if claim.owner <> p_owner then raise exception '제출 처리 시간이 지났어요. 다시 시도해 주세요.'; end if;
  if claim.completed then select * into strict s from rcy.submissions where id=claim.submission_id; return rcy.public_submission(s); end if;
  if claim.lease_until <= now() then raise exception '제출 처리 시간이 지났어요. 다시 시도해 주세요.'; end if;
  if not exists(select 1 from storage.objects where bucket_id='rcy-proofs' and name=claim.object_path) then raise exception '인증 사진이 아직 저장되지 않았어요.'; end if;
  insert into rcy.submissions(id,team_id,mission_id,note,proof_path)
    values(claim.submission_id,claim.team_id,claim.mission_id,claim.note,claim.object_path) returning * into s;
  update rcy.upload_requests set completed=true where request_id=p_request_id;
  return rcy.public_submission(s);
end;
$$;
create function public.rcy_abort_upload(p_request_id text,p_owner uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare safe_path text;
begin
  -- Serializes with commit. Only an uncommitted owner's object may be removed.
  update rcy.upload_requests set lease_until=now()
    where request_id=p_request_id and owner=p_owner and not completed
    returning object_path into safe_path;
  return safe_path;
end;
$$;

revoke all on all functions in schema rcy from public, anon, authenticated;
grant execute on all functions in schema rcy to service_role;
do $$ declare f record; begin
  for f in select oid::regprocedure as signature from pg_proc where pronamespace='public'::regnamespace and left(proname,4)='rcy_' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.signature);
    execute format('grant execute on function %s to service_role', f.signature);
  end loop;
end $$;
grant execute on function public.rcy_catalog(),public.rcy_public_snapshot(text) to anon,authenticated;
grant execute on function public.rcy_is_admin() to anon;
grant execute on function public.rcy_is_admin(),public.rcy_admin_session(),public.rcy_review_queue(),public.rcy_proof_path(uuid),public.rcy_review(uuid,text,text) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('rcy-proofs','rcy-proofs',false,327680,array['image/jpeg']);
-- Restrictive policies prevent pre-existing broad policies from exposing this new bucket.
create policy rcy_proofs_read_guard on storage.objects as restrictive for select to anon,authenticated
using(bucket_id <> 'rcy-proofs' or public.rcy_is_admin());
create policy rcy_proofs_read_admin on storage.objects for select to authenticated
using(bucket_id='rcy-proofs' and public.rcy_is_admin());
create policy rcy_proofs_insert_guard on storage.objects as restrictive for insert to anon,authenticated with check(bucket_id <> 'rcy-proofs');
create policy rcy_proofs_update_guard on storage.objects as restrictive for update to anon,authenticated using(bucket_id <> 'rcy-proofs') with check(bucket_id <> 'rcy-proofs');
create policy rcy_proofs_delete_guard on storage.objects as restrictive for delete to anon,authenticated using(bucket_id <> 'rcy-proofs');
