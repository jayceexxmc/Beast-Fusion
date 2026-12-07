begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

create or replace function public.bf_roguelite_latest_draft_pack()
returns jsonb
language plpgsql
security definer
set search_path to 'public','pg_temp'
as $function$
declare
  uid uuid:=auth.uid();
  active_run_id uuid;
  result jsonb;
begin
  if uid is null then raise exception 'Sign in to view a saved Draft Pack.'; end if;

  select id into active_run_id
  from public.bf_complex_roguelite_runs
  where user_id=uid and status in ('active','awaiting_life')
  order by created_at desc
  limit 1;
  if active_run_id is null then return null; end if;

  select jsonb_build_object(
    'request_id',request_id,
    'draft_pack',response->'draft_pack'
  ) into result
  from public.bf_complex_roguelite_requests
  where user_id=uid
    and response->'run'->>'id'=active_run_id::text
    and jsonb_typeof(response->'draft_pack')='array'
    and jsonb_array_length(response->'draft_pack')=16
    and exists(
      select 1
      from jsonb_array_elements(response->'run'->'shop') offer
      where offer->>'id'='draft_pack_16'
        and coalesce((offer->>'purchased')::boolean,false)
    )
  order by created_at desc
  limit 1;

  return result;
end
$function$;

revoke all on function public.bf_roguelite_latest_draft_pack() from public,anon;
grant execute on function public.bf_roguelite_latest_draft_pack() to authenticated;

notify pgrst, 'reload schema';
commit;
