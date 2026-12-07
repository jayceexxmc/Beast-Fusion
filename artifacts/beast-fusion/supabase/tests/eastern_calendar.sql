begin;
do $test$
declare u uuid:=gen_random_uuid();state_value jsonb;today date;before_coins bigint;rejected boolean:=false;raid_id uuid;starts_value timestamptz;
begin
 assert current_database()='beast_fusion_test';
 assert public.bf_game_day('2026-07-01 03:59:59+00')='2026-06-30';
 assert public.bf_game_day('2026-07-01 04:00:00+00')='2026-07-01';
 assert public.bf_game_day('2026-12-01 04:59:59+00')='2026-11-30';
 assert public.bf_game_day('2026-12-01 05:00:00+00')='2026-12-01';
 assert public.bf_ranked_week_start('2026-10-19 03:59:59+00')='2026-10-12';
 assert public.bf_ranked_week_start('2026-10-19 04:00:00+00')='2026-10-19';
 assert public.bf_ranked_week_start('2026-12-07 04:59:59+00')='2026-11-30';
 assert public.bf_ranked_week_start('2026-12-07 05:00:00+00')='2026-12-07';
 assert extract(epoch from public.bf_game_midnight('2026-03-09')-public.bf_game_midnight('2026-03-08'))=23*3600;
 assert extract(epoch from public.bf_game_midnight('2026-11-02')-public.bf_game_midnight('2026-11-01'))=25*3600;
 assert extract(epoch from public.bf_game_midnight('2026-03-09')-public.bf_game_midnight('2026-03-02'))=167*3600;
 assert extract(epoch from public.bf_game_midnight('2026-11-02')-public.bf_game_midnight('2026-10-26'))=169*3600;
 -- Exercise the migration against real pre-existing rows, not an empty table.
 assert (select calendar_timezone='UTC' and starts_at='2020-01-06 00:00:00+00'::timestamptz
  and ends_at='2020-01-13 00:00:00+00'::timestamptz and last_tick_at=starts_at
  from public.bf_raid_events where id='e1940000-0000-4000-8000-000000000001'),
  'Started legacy events retain their original calendar and absolute times';
 assert (select calendar_timezone='America/New_York' and starts_at=public.bf_game_midnight('2099-01-12')
  and ends_at=public.bf_game_midnight('2099-01-19') and last_tick_at=starts_at
  from public.bf_raid_events where id='e1940000-0000-4000-8000-000000000002'),
  'Future legacy events move to Eastern midnight with their tick origin';
 perform set_config('TimeZone','UTC',true);
 insert into public.bf_raid_events(starts_at,ends_at,boss,last_tick_at)
 values(public.bf_game_midnight('2027-03-08'),public.bf_game_midnight('2027-03-15'),'{}',public.bf_game_midnight('2027-03-08'))
 returning id into raid_id;
 assert (select calendar_timezone='America/New_York' and extract(epoch from ends_at-starts_at)=167*3600
  from public.bf_raid_events where id=raid_id),'Spring raid weeks are 167 hours, independent of caller timezone';
 insert into public.bf_raid_events(starts_at,ends_at,boss,last_tick_at)
 values(public.bf_game_midnight('2026-10-26'),public.bf_game_midnight('2026-11-02'),'{}',public.bf_game_midnight('2026-10-26'))
 returning id into raid_id;
 assert (select calendar_timezone='America/New_York' and extract(epoch from ends_at-starts_at)=169*3600
  from public.bf_raid_events where id=raid_id),'Autumn raid weeks are 169 hours';
 begin
  starts_value:=public.bf_game_midnight('2027-03-22');
  insert into public.bf_raid_events(starts_at,ends_at,boss,last_tick_at)
  values(starts_value-interval '4 hours',starts_value-interval '4 hours'+interval '168 hours','{}',starts_value-interval '4 hours');
 exception when check_violation then rejected:=true;end;
 assert rejected,'New events cannot use Monday UTC instead of Monday Eastern';
 rejected:=false;
 begin
  update public.bf_raid_events set calendar_timezone='America/New_York'
   where id='e1940000-0000-4000-8000-000000000001';
 exception when raise_exception then rejected:=true;end;
 assert rejected,'Started event calendar metadata is frozen too';
 rejected:=false;
 assert position('at time zone ''UTC''' in pg_get_functiondef('public.bf_market_purchase(uuid,text)'::regprocedure))>0,
  'Preserve absolute-hour market receipt identities across the repeated autumn hour';
 assert (select proconfig @> array['TimeZone=UTC'] from pg_proc where oid='public.bf_room_raid_advance()'::regprocedure),
  'Elapsed raid ticks keep their established absolute-hour buckets';
 assert (select proconfig @> array['TimeZone=America/New_York'] from pg_proc where oid='public.bf_weekly_raffle_state()'::regprocedure);
 assert (select proconfig @> array['TimeZone=America/New_York'] from pg_proc where oid='public.bf_minigame_league_state()'::regprocedure);
 insert into auth.users(id,email,raw_user_meta_data) values
  (u,'eastern-'||u||'@example.test',jsonb_build_object('username','Eastern'||left(u::text,8)));
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.initialize_profile();
 today:=public.bf_game_day();
 insert into public.bf_wallets(user_id,balance,daily_claimed_on) values(u,10000,today-1)
  on conflict(user_id) do update set balance=10000,daily_claimed_on=today-1;
 state_value:=public.bf_economy_state();
 assert (state_value#>>'{daily,available}')::boolean;
 assert (state_value#>>'{daily,next_at}')::timestamptz=public.bf_game_midnight(today+1);
 perform public.bf_economy_action('claim_daily',jsonb_build_object('request_id',gen_random_uuid()));
 assert (select daily_claimed_on=today from public.bf_wallets where user_id=u);
 select balance into before_coins from public.bf_wallets where user_id=u;
 begin perform public.bf_economy_action('claim_daily',jsonb_build_object('request_id',gen_random_uuid()));exception when raise_exception then rejected:=true;end;
 assert rejected;
 assert (select balance=before_coins from public.bf_wallets where user_id=u);
 state_value:=public.bf_bible_streak_state(u);
 assert state_value->>'timezone'='America/New_York';
 assert (state_value->>'date')::date=today;
 state_value:=public.bf_weekly_raffle_state();
 assert (state_value->>'week_end_at')::timestamptz=public.bf_game_midnight((state_value->>'week_end')::date),
  'The client receives an absolute Eastern cutoff, not a UTC-midnight date guess';
 raise notice 'PASS Eastern summer/winter midnight, Monday boundaries, 23/25-hour days, 167/169-hour weeks, unchanged hourly receipt/tick identities, daily claim/reset/retry and Bible date metadata.';
end $test$;
rollback;
