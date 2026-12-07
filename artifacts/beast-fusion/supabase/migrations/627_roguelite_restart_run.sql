begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create or replace function public.bf_roguelite_restart(p_request uuid,p_run uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid:=auth.uid();
  current_run public.bf_complex_roguelite_runs;
  active_match record;
  replay jsonb;
  result jsonb;
begin
  if uid is null then raise exception 'Sign in to restart a run.'; end if;
  if p_request is null or p_run is null then raise exception 'Restart request is invalid.'; end if;

  perform pg_advisory_xact_lock(hashtextextended('roguelite:'||uid::text,0));
  select response into replay
    from public.bf_complex_roguelite_requests
    where user_id=uid and request_id=p_request;
  if replay is not null then return replay; end if;

  select * into current_run
    from public.bf_complex_roguelite_runs
    where id=p_run and user_id=uid and status in ('active','awaiting_life')
    for update;
  if not found then raise exception 'This run is no longer active. Refresh before trying again.'; end if;

  -- Close every unfinished match through the existing forfeit path so no later
  -- battle settlement can award rewards to the run being abandoned.
  for active_match in
    select m.id
    from public.bf_complex_matches m
    where m.roguelite_run_id=current_run.id
      and m.status not in ('complete','forfeited')
    order by m.id
    for update
  loop
    perform public.bf_complex_match_forfeit(uid,active_match.id);
  end loop;

  update public.bf_complex_roguelite_battles
    set status='lost',settled_at=clock_timestamp()
    where run_id=current_run.id
      and settled_at is null
      and status in ('prepared','playing','lost');

  update public.bf_complex_roguelite_runs
    set status='forfeited',
      streak=0,
      phoenix_retry_pending=false,
      pending_battle=null,
      event=null,
      last_result=jsonb_build_object(
        'outcome','forfeit',
        'points_earned',0,
        'streak',0,
        'summary','Run forfeited to start a new run. Unfinished battle rewards were discarded.'
      ),
      updated_at=clock_timestamp()
    where id=current_run.id;

  -- The existing start routine performs the 2,000-coin debit, random draft,
  -- inventory grants, response caching, and all-or-nothing rollback.
  select public.bf_roguelite_start(p_request) into result;
  return result;
end
$function$;

revoke all on function public.bf_roguelite_restart(uuid,uuid) from public,anon;
grant execute on function public.bf_roguelite_restart(uuid,uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
