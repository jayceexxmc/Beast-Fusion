\set ON_ERROR_STOP on
begin;
do $test$
declare
  uid_one uuid:=gen_random_uuid();
  uid_two uuid:=gen_random_uuid();
  uid_three uuid:=gen_random_uuid();
  run_one uuid:=gen_random_uuid();
  run_two uuid:=gen_random_uuid();
  run_three uuid:=gen_random_uuid();
  state_payload jsonb;
  floor_order integer[];
  streak_order integer[];
  backfilled_floor integer;
  backfilled_streak integer;
  settlement_definition text;
  action_definition text;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable test DB required.';
  end if;

  insert into auth.users(id,email,raw_user_meta_data) values
    (uid_one,'roguelite-floor-qa-one-'||uid_one||'@test.invalid','{"username":"floorqaone"}'),
    (uid_two,'roguelite-floor-qa-two-'||uid_two||'@test.invalid','{"username":"floorqatwo"}'),
    (uid_three,'roguelite-floor-qa-three-'||uid_three||'@test.invalid','{"username":"floorqathree"}');

  perform set_config('request.jwt.claim.sub',uid_one::text,true);
  perform public.initialize_profile();
  perform set_config('request.jwt.claim.sub',uid_two::text,true);
  perform public.initialize_profile();
  perform set_config('request.jwt.claim.sub',uid_three::text,true);
  perform public.initialize_profile();

  insert into public.bf_complex_roguelite_runs(
    id,user_id,status,level,streak,bosses_defeated,battles_won
  ) values
    (run_one,uid_one,'complete',18,0,1,10),
    (run_two,uid_two,'complete',22,2,2,5),
    (run_three,uid_three,'complete',22,4,3,7);

  insert into public.bf_complex_roguelite_leaderboard(
    user_id,username,highest_streak,bosses_defeated,battles_won
  ) values (uid_one,'floorqaone',24,1,10);

  perform public.bf_roguelite_save_streak(run_one);
  perform public.bf_roguelite_save_streak(run_two);
  perform public.bf_roguelite_save_streak(run_three);

  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  state_payload:=public.bf_roguelite_state();
  select array_agg((entry->>'highest_floor')::integer order by (entry->>'position')::integer),
    array_agg((entry->>'highest_streak')::integer order by (entry->>'position')::integer)
  into floor_order,streak_order
  from jsonb_array_elements(state_payload->'leaderboard') as entries(entry)
  where entry->>'username' in ('floorqaone','floorqatwo','floorqathree');

  if floor_order is distinct from array[22,22,18]::integer[]
     or streak_order is distinct from array[4,2,24]::integer[] then
    raise exception 'Rogue Run standings must rank by floor first, then preserve the highest streak. Floors: %, streaks: %.',
      floor_order,streak_order;
  end if;

  select highest_floor,highest_streak into backfilled_floor,backfilled_streak
  from public.bf_complex_roguelite_leaderboard
  where user_id='81000000-0000-0000-0000-000000000001';
  if backfilled_floor<>23 or backfilled_streak<>10 then
    raise exception 'Existing leaderboard rows did not retain their streak and receive their historical floor.';
  end if;

  select highest_floor,highest_streak into backfilled_floor,backfilled_streak
  from public.bf_complex_roguelite_leaderboard
  where user_id='81000000-0000-0000-0000-000000000002';
  if backfilled_floor<>14 or backfilled_streak<>7 then
    raise exception 'Players missing a previous leaderboard row were not backfilled from run history.';
  end if;

  settlement_definition:=pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure);
  if position('case when won then r.level+1 else r.level end' in settlement_definition)=0 then
    raise exception 'Battle settlement does not record the newly reached floor.';
  end if;
  action_definition:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  if position('perform public.bf_roguelite_save_streak(r.id)' in action_definition)=0 then
    raise exception 'Skipping the Floor 10 Boss does not save the newly reached floor.';
  end if;
end
$test$;
rollback;
