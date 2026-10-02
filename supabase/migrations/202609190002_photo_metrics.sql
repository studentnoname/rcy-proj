create function public.rcy_photo_security_summary() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.rcy_is_admin() then raise insufficient_privilege using message='관리자 로그인이 필요합니다.'; end if;
  return jsonb_build_object(
    'allowed',(select count(*) from rcy.proof_access where created_at>now()-interval '24 hours' and result='authorized'),
    'unavailable',(select count(*) from rcy.proof_access where created_at>now()-interval '24 hours' and result='unavailable'),
    'retentionEnabled',(select enabled from rcy.photo_policy where id)
  );
end; $$;
revoke all on function public.rcy_photo_security_summary() from public,anon;
grant execute on function public.rcy_photo_security_summary() to authenticated,service_role;
