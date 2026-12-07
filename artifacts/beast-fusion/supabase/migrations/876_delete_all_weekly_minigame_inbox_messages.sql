begin;
select set_config('search_path', 'public, pg_temp', true);

create or replace function public.bf_inbox_delete_minigame_weekly_results()
returns jsonb
language plpgsql volatile security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  deleted_count integer;
begin
  if uid is null then
    raise exception 'Sign in required';
  end if;

  delete from public.bf_inbox_recipients r
  using public.bf_inbox_messages m
  where r.user_id = uid
    and m.id = r.message_id
    and m.request_payload->>'source' in (
      'minigame_weekly',
      'weekly_leaderboard_results',
      'weekly_minigame_consolation',
      'youknow_weekly'
    );

  get diagnostics deleted_count = row_count;
  return jsonb_build_object('deleted', deleted_count);
end
$function$;

revoke all on function public.bf_inbox_delete_minigame_weekly_results()
  from public, anon, authenticated;
grant execute on function public.bf_inbox_delete_minigame_weekly_results()
  to authenticated;

notify pgrst, 'reload schema';
commit;
