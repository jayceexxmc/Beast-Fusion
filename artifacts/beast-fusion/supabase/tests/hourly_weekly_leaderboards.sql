begin;
do $test$
declare
 uid uuid:=gen_random_uuid();
 current_week date:=public.bf_ranked_week_start(clock_timestamp());
 payload jsonb;
begin
 assert not has_function_privilege('authenticated','public.bf_weekly_leaderboards_refresh(boolean)','execute');
 assert not has_table_privilege('authenticated','public.bf_ranked_weekly_entries','SELECT');
 insert into auth.users(id,email,raw_user_meta_data)
  values(uid,'hourly-weekly-'||uid||'@test.invalid',jsonb_build_object('username','HourlyBoardQA'));
 perform set_config('request.jwt.claim.sub',uid::text,true);
 perform public.initialize_profile();

 -- Simulate a just-completed hour so this batch is intentionally throttled.
 update public.bf_weekly_leaderboard_refresh_state
  set refreshed_at=clock_timestamp() where singleton;
 insert into public.bf_coin_events(user_id,event_key,kind,amount,details,created_at)
  values(uid,'mini-result:hourly-weekly-test','minigame',42,
   jsonb_build_object('game','youknow','outcome','win'),clock_timestamp());
 insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)
  values(uid,'chess','normal',gen_random_uuid(),'win',clock_timestamp());
 insert into public.bf_ranked_wins(user_id,match_kind,match_id,completed_at)
  values(uid,'solo',gen_random_uuid(),clock_timestamp());

 assert not exists(select 1 from public.bf_youknow_weekly_entries where week_start=current_week and user_id=uid),
  'YouKnow standings must not update on each match receipt';
 assert not exists(select 1 from public.bf_minigame_weekly_entries where game='chess' and week_start=current_week and user_id=uid),
  'Minigame standings must not update on each result';
 assert not exists(select 1 from public.bf_ranked_weekly_entries where week_start=current_week and user_id=uid),
  'Ranked weekly standings must not update on each win';
 assert public.bf_weekly_leaderboards_refresh(false)=0,
  'The ordinary batch should respect the hourly throttle';

 perform public.bf_weekly_leaderboards_refresh(true);
 assert(select won_coins=42 and wins=1 from public.bf_youknow_weekly_entries where week_start=current_week and user_id=uid),
  'YouKnow receipt should be included by the batch';
 assert(select wins=1 and won_coins=0 from public.bf_minigame_weekly_entries
  where game='chess' and week_start=current_week and user_id=uid),
  'Minigame win should be included by the batch';
 assert(select wins=1 from public.bf_ranked_weekly_entries where week_start=current_week and user_id=uid),
  'Ranked win should be included by the batch';

 perform public.bf_weekly_leaderboards_refresh(true);
 assert(select won_coins=42 and wins=1 from public.bf_youknow_weekly_entries where week_start=current_week and user_id=uid),
  'Repeating a batch must not duplicate score totals';
 assert(select wins=1 from public.bf_minigame_weekly_entries
  where game='chess' and week_start=current_week and user_id=uid),
  'Repeating a batch must not duplicate minigame wins';
 assert(select wins=1 from public.bf_ranked_weekly_entries where week_start=current_week and user_id=uid),
  'Repeating a batch must not duplicate Ranked wins';
 raise notice 'PASS hourly delay, server-only refresh, durable source reconciliation and idempotent score aggregation.';
end $test$;
rollback;
