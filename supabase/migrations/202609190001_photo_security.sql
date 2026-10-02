-- Photos are served only by the authenticated Edge proxy. No client Storage access.
create table rcy.admin_activity(session_id uuid primary key, user_id uuid not null, last_active timestamptz not null default now());
create table rcy.proof_access(id uuid primary key default gen_random_uuid(), user_id uuid not null, submission_id uuid not null, result text not null, created_at timestamptz not null default now());
create index rcy_proof_access_time on rcy.proof_access(created_at);
create table rcy.cancelled_requests(request_id text primary key, fingerprint text not null, created_at timestamptz not null default now());
create table rcy.photo_policy(id boolean primary key default true check(id), delete_after timestamptz, enabled boolean not null default false);
insert into rcy.photo_policy(id) values(true);
alter table rcy.submissions add column proof_deleted_at timestamptz;
alter table rcy.submissions add column proof_delete_pending boolean not null default false;
do $$ declare t text; begin
  foreach t in array array['admin_activity','proof_access','cancelled_requests','photo_policy'] loop
    execute format('alter table rcy.%I enable row level security',t);
    execute format('revoke all on rcy.%I from public,anon,authenticated',t);
    execute format('grant all on rcy.%I to service_role',t);
  end loop;
end $$;

create function rcy.admin_allowed(p_user uuid,p_session text,p_aal text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from rcy.admins a join auth.users u on u.id=a.user_id
    join auth.sessions s on s.user_id=a.user_id
    left join rcy.admin_activity v on v.session_id=s.id and v.user_id=a.user_id
    where a.user_id=p_user and a.enabled and (u.banned_until is null or u.banned_until<=now())
      and s.id::text=p_session and (s.not_after is null or s.not_after>now())
      and coalesce(v.last_active,(to_jsonb(s)->>'created_at')::timestamptz)>now()-interval '15 minutes'
      and (p_aal='aal2' or not exists(select 1 from auth.mfa_factors f where f.user_id=a.user_id and f.status='verified')));
$$;
create or replace function public.rcy_is_admin() returns boolean
language sql stable security definer set search_path='' as $$
  select rcy.admin_allowed(auth.uid(),auth.jwt()->>'session_id',auth.jwt()->>'aal');
$$;
create function public.rcy_touch_admin() returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if not public.rcy_is_admin() then return false; end if;
  insert into rcy.admin_activity(session_id,user_id) values((auth.jwt()->>'session_id')::uuid,auth.uid())
    on conflict(session_id) do update set last_active=now();
  delete from rcy.admin_activity v where not exists(select 1 from auth.sessions s where s.id=v.session_id);
  return true;
end; $$;

create function public.rcy_authorize_proof(p_user uuid,p_session text,p_aal text,p_submission uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare path text;
begin
  if not rcy.admin_allowed(p_user,p_session,p_aal) then return jsonb_build_object('status',403); end if;
  begin
    perform rcy.consume('proof-global',1,0,300,0,date_trunc('minute',now())+interval '1 minute');
    perform rcy.consume('proof-user:'||p_user,1,0,60,0,date_trunc('minute',now())+interval '1 minute');
    perform rcy.consume('proof-session:'||p_session,1,0,40,0,date_trunc('minute',now())+interval '1 minute');
  exception when sqlstate 'P0429' then return jsonb_build_object('status',429); end;
  select proof_path into path from rcy.submissions where id=p_submission and proof_deleted_at is null and not proof_delete_pending;
  insert into rcy.proof_access(user_id,submission_id,result) values(p_user,p_submission,case when path is null then 'unavailable' else 'authorized' end);
  delete from rcy.proof_access where created_at<now()-interval '30 days';
  if path is null then return jsonb_build_object('status',404); end if;
  return jsonb_build_object('status',200,'path',path);
end; $$;
revoke all on function public.rcy_proof_path(uuid) from public,anon,authenticated;
drop policy rcy_proofs_read_admin on storage.objects;
alter policy rcy_proofs_read_guard on storage.objects using(bucket_id<>'rcy-proofs');

-- Receipt resolution atomically prevents a delayed upload from resurrecting a released request.
alter function public.rcy_begin_upload(text,text,text,integer,text,text,text) rename to rcy_begin_upload_internal;
revoke all on function public.rcy_begin_upload_internal(text,text,text,integer,text,text,text) from public,anon,authenticated,service_role;
create function public.rcy_begin_upload(p_request_id text,p_fingerprint text,p_ip_hash text,p_bytes integer,p_team_id text,p_mission_id text,p_note text) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('rcy-upload:'||p_request_id,0));
  if exists(select 1 from rcy.cancelled_requests where request_id=p_request_id) then raise exception '종료된 제출 요청입니다. 결과를 다시 확인해 주세요.'; end if;
  return public.rcy_begin_upload_internal(p_request_id,p_fingerprint,p_ip_hash,p_bytes,p_team_id,p_mission_id,p_note);
end; $$;
create function public.rcy_resolve_upload(p_request_id text,p_fingerprint text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r rcy.upload_requests; saved jsonb;
begin
  if p_request_id is null or p_request_id !~ '^[A-Za-z0-9_-]{16,80}$' or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$' then raise exception '잘못된 요청입니다.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('rcy-upload:'||p_request_id,0));
  select * into r from rcy.upload_requests where request_id=p_request_id for update;
  if found then
    if r.fingerprint<>p_fingerprint then return jsonb_build_object('status','unknown'); end if;
    if r.completed then
      select rcy.public_submission(s) into saved from rcy.submissions s where id=r.submission_id;
      return jsonb_build_object('status','completed','submission',saved);
    end if;
    if r.reserved or r.cleanup_pending then return jsonb_build_object('status','pending'); end if;
  end if;
  if exists(select 1 from rcy.cancelled_requests where request_id=p_request_id and fingerprint<>p_fingerprint) then return jsonb_build_object('status','unknown'); end if;
  insert into rcy.cancelled_requests(request_id,fingerprint) values(p_request_id,p_fingerprint) on conflict do nothing;
  return jsonb_build_object('status','released');
end; $$;

-- Disabled until the operator sets an agreed event end/retention date.
create function public.rcy_photo_expiry(p_apply boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cutoff timestamptz; result jsonb;
begin
  select delete_after into cutoff from rcy.photo_policy where id and enabled and delete_after<=now();
  if cutoff is null then return '[]'::jsonb; end if;
  if p_apply then
    with batch as (select id from rcy.submissions where proof_deleted_at is null and submitted_at<=cutoff and status<>'pending' order by submitted_at limit 100 for update skip locked)
    update rcy.submissions s set proof_delete_pending=true from batch b where s.id=b.id;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'path',proof_path)),'[]'::jsonb) into result
    from (select id,proof_path from rcy.submissions where proof_deleted_at is null and submitted_at<=cutoff and status<>'pending'
      and (not p_apply or proof_delete_pending) order by submitted_at limit 100) q;
  return result;
end; $$;
create function public.rcy_photo_expired(p_submission uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  update rcy.submissions s set proof_deleted_at=now(),proof_delete_pending=false
    where id=p_submission and proof_delete_pending and proof_deleted_at is null
      and not exists(select 1 from storage.objects o where o.bucket_id='rcy-proofs' and o.name=s.proof_path);
  return found;
end; $$;

revoke all on function rcy.admin_allowed(uuid,text,text) from public,anon,authenticated;
grant execute on function rcy.admin_allowed(uuid,text,text) to service_role;
do $$ declare f record; begin
  for f in select oid::regprocedure signature from pg_proc where pronamespace='public'::regnamespace and proname in
    ('rcy_touch_admin','rcy_authorize_proof','rcy_begin_upload','rcy_resolve_upload','rcy_photo_expiry','rcy_photo_expired') loop
    execute format('revoke all on function %s from public,anon,authenticated',f.signature);
    execute format('grant execute on function %s to service_role',f.signature);
  end loop;
end $$;
grant execute on function public.rcy_touch_admin() to authenticated;
