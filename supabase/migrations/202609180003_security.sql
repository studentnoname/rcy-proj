-- Bound anonymous work independently of untrusted forwarded-IP signals.
create or replace function public.rcy_attempt(p_ip_hash text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then raise exception '잘못된 요청입니다.'; end if;
  perform rcy.consume('attempt-minute-global',1,0,600,0,date_trunc('minute',now())+interval '1 minute');
  perform rcy.consume('attempt-day-global',1,0,6000,0,date_trunc('day',now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'+interval '1 day');
  perform rcy.consume('minute:'||p_ip_hash,1,0,240,0,date_trunc('minute',now())+interval '1 minute');
  -- Expired throttling metadata has no scoring or audit value. Retain one extra day
  -- so refunds never lose a live daily budget. Event/team budgets are preserved.
  delete from rcy.limits where expires_at<now()-interval '1 day'
    and (key like 'minute:%' or key like 'day-ip:%');
end; $$;
revoke all on function public.rcy_attempt(text) from public,anon,authenticated;
grant execute on function public.rcy_attempt(text) to service_role;

-- A failed, fully cleaned request cannot contain a committed submission. Expiry
-- removes only its private retry metadata, never activity records or photos.
create index rcy_released_upload_expiry on rcy.upload_requests(lease_until)
  where not completed and not reserved and not cleanup_pending;
create function public.rcy_prune_released_uploads() returns integer
language plpgsql security definer set search_path = '' as $$
declare removed integer;
begin
  with stale as (
    select request_id from rcy.upload_requests r
    where not completed and not reserved and not cleanup_pending
      and lease_until<now()-interval '7 days'
      and not exists(select 1 from rcy.submissions s where s.id=r.submission_id)
      and not exists(select 1 from storage.objects o where o.bucket_id='rcy-proofs' and o.name=r.object_path)
    order by lease_until limit 500 for update skip locked
  ) delete from rcy.upload_requests r using stale where r.request_id=stale.request_id;
  get diagnostics removed=row_count;
  return removed;
end; $$;
revoke all on function public.rcy_prune_released_uploads() from public,anon,authenticated;
grant execute on function public.rcy_prune_released_uploads() to service_role;
