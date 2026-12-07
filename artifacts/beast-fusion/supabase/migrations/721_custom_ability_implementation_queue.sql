begin;
set local lock_timeout = '5s';

create or replace function public.bf_admin_complex_ability_requests()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  result jsonb;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  select coalesce(jsonb_agg(
    to_jsonb(request) || jsonb_build_object(
      'username', coalesce(nullif(btrim(profile.username), ''), request.user_id::text)
    ) order by case request.status when 'pending' then 0 else 1 end, request.created_at
  ), '[]'::jsonb)
  into result
  from public.bf_complex_ability_requests request
  left join public.profiles profile on profile.id = request.user_id
  where request.status in ('pending', 'approved');
  return result;
end
$function$;

notify pgrst, 'reload schema';
commit;
