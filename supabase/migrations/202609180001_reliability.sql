-- Preserve the initial migration; upgrades are recorded separately.
alter table rcy.upload_requests add column reserved_bytes integer not null default 0;
alter table rcy.upload_requests add column ip_budget text;
alter table rcy.upload_requests add column budget_until timestamptz;
alter table rcy.upload_requests add column reserved boolean not null default false;
alter table rcy.upload_requests add column cleanup_pending boolean not null default false;

create or replace function public.rcy_begin_upload(p_request_id text,p_fingerprint text,p_ip_hash text,p_bytes integer,p_team_id text,p_mission_id text,p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare claim rcy.upload_requests; day_end timestamptz := date_trunc('day',now() at time zone 'UTC') at time zone 'UTC' + interval '1 day';
begin
  if p_request_id is null or p_request_id !~ '^[A-Za-z0-9_-]{16,80}$' or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$'
    or p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' or p_bytes is null or p_bytes not between 1 and 327680
    or p_note is null or length(p_note)>1000 then raise exception '제출 내용을 확인해 주세요.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('rcy-upload:'||p_request_id,0));
  select * into claim from rcy.upload_requests where request_id=p_request_id for update;
  if found then
    if claim.fingerprint <> p_fingerprint then raise exception '다른 내용으로 사용된 요청입니다.'; end if;
    if claim.completed then return jsonb_build_object('submission',(select rcy.public_submission(s) from rcy.submissions s where s.id=claim.submission_id)); end if;
    if claim.cleanup_pending or claim.lease_until > now() then raise exception using errcode='P0409',message='이전 인증을 확인 중이에요. 잠시 후 다시 시도해 주세요.'; end if;
    if claim.reserved then
      -- Reuse an expired reservation and its immutable object; do not charge twice.
      update rcy.upload_requests set lease_until=now()+interval '5 minutes' where request_id=p_request_id;
      return jsonb_build_object('owner',claim.owner,'path',claim.object_path);
    end if;
  end if;
  if not exists(select 1 from rcy.teams where id=p_team_id) or not exists(select 1 from rcy.missions where id=p_mission_id) then raise exception '조와 미션을 확인해 주세요.'; end if;
  perform rcy.consume('day-ip:'||p_ip_hash,1,p_bytes,600,104857600,day_end);
  perform rcy.consume('day-team:'||p_team_id,1,p_bytes,200,52428800,day_end);
  perform rcy.consume('event',1,p_bytes,4000,786432000,'9999-01-01'::timestamptz);
  claim.request_id:=p_request_id; claim.fingerprint:=p_fingerprint;
  claim.submission_id:=coalesce(claim.submission_id,gen_random_uuid()); claim.owner:=gen_random_uuid();
  claim.team_id:=p_team_id; claim.mission_id:=p_mission_id; claim.note:=p_note;
  claim.object_path:=claim.submission_id::text||'/'||claim.owner::text||'.jpg';
  claim.lease_until:=now()+interval '5 minutes'; claim.completed:=false;
  claim.reserved_bytes:=p_bytes; claim.ip_budget:='day-ip:'||p_ip_hash; claim.budget_until:=day_end;
  claim.reserved:=true; claim.cleanup_pending:=false;
  insert into rcy.upload_requests values(claim.*) on conflict(request_id) do update set
    owner=claim.owner,object_path=claim.object_path,lease_until=claim.lease_until,
    reserved_bytes=claim.reserved_bytes,ip_budget=claim.ip_budget,budget_until=claim.budget_until,
    reserved=true,cleanup_pending=false;
  return jsonb_build_object('owner',claim.owner,'path',claim.object_path);
end; $$;

create or replace function public.rcy_abort_upload(p_request_id text,p_owner uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare safe_path text;
begin
  update rcy.upload_requests set lease_until=now(),cleanup_pending=true
    where request_id=p_request_id and owner=p_owner and not completed
    returning object_path into safe_path;
  return safe_path;
end; $$;

create function public.rcy_release_upload(p_request_id text,p_owner uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare claim rcy.upload_requests;
begin
  select * into strict claim from rcy.upload_requests where request_id=p_request_id for update;
  if claim.owner<>p_owner or claim.completed or not claim.cleanup_pending then return false; end if;
  if exists(select 1 from storage.objects where bucket_id='rcy-proofs' and name=claim.object_path) then return false; end if;
  if claim.reserved then
    -- A daily bucket may already belong to a new day. Never refund a newer bucket.
    update rcy.limits set count=greatest(0,count-1),bytes=greatest(0,bytes-claim.reserved_bytes)
      where (key in (claim.ip_budget,'day-team:'||claim.team_id) and expires_at=claim.budget_until)
        or key='event';
  end if;
  update rcy.upload_requests set reserved=false,cleanup_pending=false where request_id=p_request_id;
  return true;
end; $$;
revoke all on function public.rcy_release_upload(text,uuid) from public,anon,authenticated;
grant execute on function public.rcy_release_upload(text,uuid) to service_role;

create function public.rcy_upload_status(p_request_id text,p_fingerprint text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select case when fingerprint<>p_fingerprint then 'conflict'
    when completed then 'completed' when reserved or cleanup_pending then 'pending' else 'released' end
    from rcy.upload_requests where request_id=p_request_id),'absent');
$$;
revoke all on function public.rcy_upload_status(text,text) from public,anon,authenticated;
grant execute on function public.rcy_upload_status(text,text) to service_role;

create function public.rcy_cleanup_expired(p_request_id text,p_owner uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare safe_path text;
begin
  update rcy.upload_requests set cleanup_pending=true,lease_until=now()
    where request_id=p_request_id and owner=p_owner and not completed and lease_until<now()-interval '1 minute'
    returning object_path into safe_path;
  return safe_path;
end; $$;
revoke all on function public.rcy_cleanup_expired(text,uuid) from public,anon,authenticated;
grant execute on function public.rcy_cleanup_expired(text,uuid) to service_role;

alter table rcy.public_state add column revision bigint not null default 0;
alter table rcy.public_state add column epoch uuid not null default gen_random_uuid();
create table rcy.submission_changes (
  id uuid primary key, revision bigint not null, deleted boolean not null, payload jsonb
);
create index rcy_changes_revision on rcy.submission_changes(revision);
alter table rcy.submission_changes enable row level security;
revoke all on rcy.submission_changes from public,anon,authenticated;
grant all on rcy.submission_changes to service_role;
drop trigger rcy_submission_changed on rcy.submissions;
create or replace function rcy.changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v bigint; payload jsonb; item_id uuid;
begin
  if tg_op='UPDATE' and rcy.public_submission(old)=rcy.public_submission(new) then return null; end if;
  if tg_op='DELETE' then item_id:=old.id; else item_id:=new.id; payload:=rcy.public_submission(new); end if;
  -- One transactional counter, not a sequence: commits cannot overtake an unread change.
  update rcy.public_state set revision=revision+1,version=gen_random_uuid() where id returning revision into v;
  insert into rcy.submission_changes values(item_id,v,tg_op='DELETE',payload)
    on conflict(id) do update set revision=v,deleted=excluded.deleted,payload=excluded.payload;
  return null;
end; $$;
create trigger rcy_submission_changed after insert or update or delete on rcy.submissions
for each row execute function rcy.changed();
insert into rcy.submission_changes select id,row_number() over(order by submitted_at,id),false,rcy.public_submission(s) from rcy.submissions s;
update rcy.public_state set revision=(select coalesce(max(revision),0) from rcy.submission_changes);

create function public.rcy_public_changes(p_cursor text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare state rcy.public_state; since bigint:=0; reset boolean:=true;
begin
  select * into strict state from rcy.public_state where id;
  if p_cursor is not null and split_part(p_cursor,':',1)=state.epoch::text
    and split_part(p_cursor,':',2) ~ '^[0-9]{1,18}$' then
    since:=split_part(p_cursor,':',2)::bigint;
    reset:=since>state.revision;
  end if;
  if reset then since:=0; end if;
  return jsonb_build_object('version',state.epoch::text||':'||state.revision::text,'reset',reset,
    'changes',(select coalesce(jsonb_agg(payload order by revision),'[]'::jsonb) from rcy.submission_changes where revision>since and not deleted),
    'deletedIds',(select coalesce(jsonb_agg(id),'[]'::jsonb) from rcy.submission_changes where revision>since and deleted));
end; $$;
revoke all on function public.rcy_public_changes(text) from public,anon,authenticated;
grant execute on function public.rcy_public_changes(text) to anon,authenticated,service_role;

create function public.rcy_review_page(p_team text default null,p_after_time timestamptz default null,p_after_id uuid default null,p_limit integer default 6) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare items jsonb; total integer; next_cursor jsonb;
begin
  if not public.rcy_is_admin() then raise insufficient_privilege using message='관리자 로그인이 필요합니다.'; end if;
  if p_limit not between 1 and 50 or p_limit is null or ((p_after_time is null)<>(p_after_id is null)) then raise exception '조회 범위를 확인해 주세요.'; end if;
  select count(*) into total from rcy.submissions where status='pending' and (p_team is null or team_id=p_team);
  select coalesce(jsonb_agg(rcy.public_submission(s)||jsonb_build_object('note',s.note,'hasProof',true) order by submitted_at,id),'[]'::jsonb)
    into items from (select * from rcy.submissions where status='pending' and (p_team is null or team_id=p_team)
      and (p_after_time is null or (submitted_at,id)>(p_after_time,p_after_id)) order by submitted_at,id limit p_limit+1) s;
  if jsonb_array_length(items)>p_limit then
    items:=items-p_limit;
    next_cursor:=jsonb_build_object('time',items->(p_limit-1)->>'submittedAt','id',items->(p_limit-1)->>'id');
  end if;
  return jsonb_build_object('items',items,'total',total,'next',next_cursor);
end; $$;
revoke all on function public.rcy_review_page(text,timestamptz,uuid,integer) from public,anon,authenticated;
grant execute on function public.rcy_review_page(text,timestamptz,uuid,integer) to authenticated,service_role;
