alter table rcy.missions drop constraint missions_base_point_check;
alter table rcy.missions add constraint missions_base_point_check check(base_point between 1 and 30);
alter table rcy.missions alter column base_point drop not null;
alter table rcy.missions add column enabled boolean not null default true;
alter table rcy.missions add column sort_order integer not null default 999;
alter table rcy.missions add constraint missions_enabled_score check(not enabled or base_point is not null);
alter table rcy.missions add column repeat_point integer not null default 1 check(repeat_point between 1 and 30);
alter table rcy.missions add column one_time boolean not null default false;
alter table rcy.missions add column daily_limit integer check(daily_limit between 1 and 3);
alter table rcy.missions add column category_daily_limit integer check(category_daily_limit between 1 and 3);
alter table rcy.submissions drop constraint submissions_check;
alter table rcy.submissions add constraint submissions_score_status check(
  (status='approved' and awarded_point is not null and awarded_point between 1 and 60)
  or (status<>'approved' and awarded_point is null));

create or replace function public.rcy_catalog() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'teams',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by id),'[]'::jsonb) from rcy.teams),
    'missions',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'description',description,'basePoint',base_point,'repeatPoint',repeat_point,'category',category,'oneTime',one_time,'dailyLimit',daily_limit,'categoryDailyLimit',category_daily_limit,'enabled',enabled) order by sort_order,id),'[]'::jsonb) from rcy.missions)
  );
$$;

create function rcy.assert_mission_available(p_team text,p_mission text,p_submitted_at timestamptz,p_exclude uuid default null,p_approved_only boolean default false) returns void
language plpgsql set search_path = '' as $$
declare m rcy.missions; count_mission integer; count_day integer; count_category integer;
begin
  select * into strict m from rcy.missions where id=p_mission;
  if not m.enabled or m.base_point is null then raise exception '점수 확정 후 인증할 수 있는 미션이에요.'; end if;
  select count(*) filter(where s.mission_id=m.id),
    count(*) filter(where s.mission_id=m.id and (s.submitted_at at time zone 'Asia/Seoul')::date=(p_submitted_at at time zone 'Asia/Seoul')::date),
    count(*) filter(where other.category=m.category and (s.submitted_at at time zone 'Asia/Seoul')::date=(p_submitted_at at time zone 'Asia/Seoul')::date)
    into count_mission,count_day,count_category from rcy.submissions s join rcy.missions other on other.id=s.mission_id
    where s.team_id=p_team and (p_exclude is null or s.id<>p_exclude)
      and (s.status='approved' or (not p_approved_only and s.status='pending'));
  if m.one_time and count_mission>0 then raise exception '조별 1회만 참여할 수 있는 미션이에요.'; end if;
  if m.daily_limit is not null and count_day>=m.daily_limit then raise exception '이 미션의 조별 일일 참여 한도에 도달했어요.'; end if;
  if m.category_daily_limit is not null and count_category>=m.category_daily_limit then raise exception '이 활동 분야의 조별 일일 참여 한도에 도달했어요.'; end if;
end; $$;
revoke all on function rcy.assert_mission_available(text,text,timestamptz,uuid,boolean) from public,anon,authenticated;
grant execute on function rcy.assert_mission_available(text,text,timestamptz,uuid,boolean) to service_role;

create or replace function public.rcy_commit_upload(p_request_id text,p_owner uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare claim rcy.upload_requests; s rcy.submissions;
begin
  select * into strict claim from rcy.upload_requests where request_id=p_request_id for update;
  if claim.owner<>p_owner then raise exception '제출 처리 시간이 지났어요. 다시 시도해 주세요.'; end if;
  if claim.completed then select * into strict s from rcy.submissions where id=claim.submission_id; return rcy.public_submission(s); end if;
  if claim.cleanup_pending or claim.lease_until<=now() then raise exception '제출 처리 시간이 지났어요. 다시 시도해 주세요.'; end if;
  if not exists(select 1 from storage.objects where bucket_id='rcy-proofs' and name=claim.object_path) then raise exception '인증 사진이 아직 저장되지 않았어요.'; end if;
  perform 1 from rcy.teams where id=claim.team_id for update;
  perform rcy.assert_mission_available(claim.team_id,claim.mission_id,now());
  insert into rcy.submissions(id,team_id,mission_id,note,proof_path) values(claim.submission_id,claim.team_id,claim.mission_id,claim.note,claim.object_path) returning * into s;
  update rcy.upload_requests set completed=true where request_id=p_request_id;
  return rcy.public_submission(s);
end; $$;

create or replace function public.rcy_review(p_submission_id uuid,p_action text,p_reason text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s rcy.submissions; m rcy.missions; points integer; target_team text;
begin
  if not public.rcy_is_admin() then raise insufficient_privilege using message='관리자 로그인이 필요합니다.'; end if;
  if p_action not in ('approve','reject') or p_action is null then raise exception '심사 동작을 확인해 주세요.'; end if;
  if p_action='reject' and (p_reason is null or length(trim(p_reason)) not between 1 and 300) then raise exception '반려 사유를 1~300자로 입력해 주세요.'; end if;
  select team_id into strict target_team from rcy.submissions where id=p_submission_id;
  perform 1 from rcy.teams where id=target_team for update;
  select * into strict s from rcy.submissions where id=p_submission_id for update;
  if s.status<>'pending' then raise exception '이미 심사한 인증입니다.'; end if;
  if p_action='approve' then
    perform rcy.assert_mission_available(s.team_id,s.mission_id,s.submitted_at,s.id,true);
    select * into strict m from rcy.missions where id=s.mission_id;
    if exists(select 1 from rcy.submissions where team_id=s.team_id and mission_id=s.mission_id and status='approved') then points:=m.repeat_point;
    else points:=m.base_point; end if;
  end if;
  update rcy.submissions set status=case when p_action='approve' then 'approved' else 'rejected' end,
    awarded_point=points,reviewed_at=now(),reviewed_by=auth.uid(),rejection_reason=case when p_action='reject' then trim(p_reason) else null end
    where id=s.id returning * into s;
  insert into rcy.review_audit(submission_id,reviewer_id,action,reason,awarded_point) values(s.id,auth.uid(),p_action,s.rejection_reason,points);
  return rcy.public_submission(s);
end; $$;
