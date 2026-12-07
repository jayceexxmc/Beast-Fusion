begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

create or replace function public.bf_roguelite_save_streak(p_run uuid)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $function$
declare
  v_run record;
begin
  select r.user_id,r.streak,r.bosses_defeated,r.battles_won,
    coalesce(nullif(trim(p.username),''),'Explorer') as username
  into v_run
  from public.bf_complex_roguelite_runs r
  join public.profiles p on p.id=r.user_id
  where r.id=p_run;

  if not found or v_run.streak<=0 then return; end if;

  insert into public.bf_complex_roguelite_leaderboard(
    user_id,username,highest_streak,bosses_defeated,battles_won
  ) values (
    v_run.user_id,v_run.username,v_run.streak,v_run.bosses_defeated,v_run.battles_won
  )
  on conflict(user_id) do update set
    highest_streak=greatest(public.bf_complex_roguelite_leaderboard.highest_streak,excluded.highest_streak),
    bosses_defeated=greatest(public.bf_complex_roguelite_leaderboard.bosses_defeated,excluded.bosses_defeated),
    battles_won=greatest(public.bf_complex_roguelite_leaderboard.battles_won,excluded.battles_won),
    username=excluded.username,
    updated_at=clock_timestamp();
end
$function$;

create or replace function public.bf_roguelite_abandon_run(p_user uuid,p_run uuid)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $function$
declare
  v_run public.bf_complex_roguelite_runs;
  v_match record;
begin
  select * into v_run
  from public.bf_complex_roguelite_runs
  where id=p_run and user_id=p_user and status in ('active','awaiting_life')
  for update;
  if not found then raise exception 'This run is no longer active.'; end if;

  perform public.bf_roguelite_save_streak(v_run.id);

  for v_match in
    select m.id,m.status
    from public.bf_complex_matches m
    join public.bf_complex_roguelite_battles b on b.id=m.roguelite_battle_id
    where m.roguelite_run_id=v_run.id
      and m.status<>'complete'
      and (m.status<>'forfeited' or b.settled_at is null)
    order by m.id
    for update of m
  loop
    if v_match.status<>'forfeited' then
      perform public.bf_complex_match_forfeit(p_user,v_match.id);
    else
      perform public.bf_roguelite_settle_match(v_match.id);
    end if;
  end loop;

  update public.bf_complex_roguelite_battles
  set status='lost',settled_at=clock_timestamp()
  where run_id=v_run.id
    and settled_at is null
    and status in ('prepared','playing','lost');
end
$function$;

revoke all on function public.bf_roguelite_save_streak(uuid) from public,anon,authenticated;
revoke all on function public.bf_roguelite_abandon_run(uuid,uuid) from public,anon,authenticated;

do $patch_forfeit_paths$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_complex_match_forfeit(uuid,uuid)'::regprocedure);
  v_old:=$old$where id=p_match returning * into v_match;
  return jsonb_build_object('status',v_match.status,'winner_user_id',v_match.winner_user_id,'version',v_match.version);$old$;
  v_new:=$new$where id=p_match returning * into v_match;
  if v_match.roguelite_run_id is not null then
    perform public.bf_roguelite_save_streak(v_match.roguelite_run_id);
    perform public.bf_roguelite_settle_match(p_match);
  end if;
  return jsonb_build_object('status',v_match.status,'winner_user_id',v_match.winner_user_id,'version',v_match.version);$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely add Roguelite leaderboard handling to match forfeits.'; end if;
  execute replace(v_definition,v_old,v_new);

  v_definition:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  v_old:=$old$  elsif p_action='forfeit_run' then
    update public.bf_complex_roguelite_runs set status='forfeited',streak=0,pending_battle=null,event=null,
      last_result=jsonb_build_object('outcome','forfeit','points_earned',0,'streak',0,
        'summary','Run forfeited. Your highest streak remains on the leaderboard.'),
      updated_at=clock_timestamp() where id=r.id;$old$;
  v_new:=$new$  elsif p_action='forfeit_run' then
    perform public.bf_roguelite_abandon_run(uid,r.id);
    update public.bf_complex_roguelite_runs set status='forfeited',streak=0,pending_battle=null,event=null,
      last_result=jsonb_build_object('outcome','forfeit','points_earned',0,'streak',0,
        'summary','Run forfeited. Your highest streak remains on the leaderboard.'),
      updated_at=clock_timestamp() where id=r.id;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely preserve the streak when forfeiting a Roguelite run.'; end if;
  execute replace(v_definition,v_old,v_new);

  v_definition:=pg_get_functiondef('public.bf_roguelite_restart(uuid,uuid)'::regprocedure);
  v_old:=$old$  -- Close every unfinished match through the existing forfeit path so no later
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
      and status in ('prepared','playing','lost');$old$;
  v_new:=$new$  -- Save the current best, then close matches and discard unfinished battle rewards.
  perform public.bf_roguelite_abandon_run(uid,current_run.id);$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely discard unfinished Roguelite restart rewards.'; end if;
  execute replace(v_definition,v_old,v_new);
end
$patch_forfeit_paths$;

do $patch_settlement_fallback$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure);
  v_old:=$old$  if m.status='forfeited' then
    select coalesce(sum(amount),0) into points_earned$old$;
  v_new:=$new$  if m.status='forfeited' then
    perform public.bf_roguelite_save_streak(r.id);
    select coalesce(sum(amount),0) into points_earned$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely preserve Roguelite streaks during forfeiture settlement.'; end if;
  execute replace(v_definition,v_old,v_new);
end
$patch_settlement_fallback$;

notify pgrst,'reload schema';
commit;
