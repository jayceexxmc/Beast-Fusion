begin;
-- Keep this feature's fixed per-second coin rate independent of calendar bonuses.
create or replace function public.bf_is_double_reward_weekend(p_at timestamptz default clock_timestamp())
returns boolean language sql immutable as $weekday$
  select false
$weekday$;

do $test$
declare
  u uuid:=gen_random_uuid();
  c uuid;
  session_id uuid:=gen_random_uuid();
  r jsonb;
  stamp timestamptz;
  account_xp_before integer;
  pet_xp_before bigint;
  coins_before bigint;
  total_before bigint;
  source_id uuid;
  v_next_day_start timestamptz;
  v_active_seconds_before bigint;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(u,u::text||'@care-playpen.test',jsonb_build_object('username','PlaypenQA'||left(u::text,8)));
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.initialize_profile();
  select id into c from public.cards where owner_id=u and category='Animal' order by id limit 1;
  assert c is not null, 'The test player needs a starter animal';
  perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));

  r:=public.bf_care_playpen_action('start',jsonb_build_object('session_id',session_id,'card_id',c));
  assert (r->>'session_active')::boolean and (r->>'seconds_awarded')::integer=0,
    format('The new Playpen session should start without an immediate payout: %s',r);
  select total_xp into account_xp_before from public.profiles where id=u;
  select xp into pet_xp_before from public.bf_companions where user_id=u and card_id=c;
  select balance into coins_before from public.bf_wallets where user_id=u;

  -- Fractional heartbeat time must carry forward, not disappear on every pulse.
  stamp:=clock_timestamp();
  update public.bf_care_playpen_sessions
  set last_heartbeat_at=stamp-interval '15.5 seconds'
  where user_id=u;
  r:=public.bf_care_playpen_settle(u,session_id,stamp);
  assert (r->>'seconds_awarded')::integer=15 and (r->>'coins')::integer=15
    and (r->>'account_xp')::integer=15 and (r->>'pet_xp')::integer=15,
    format('A 15.5 second heartbeat should award exactly 15 of each: %s',r);
  r:=public.bf_care_playpen_settle(u,session_id,stamp);
  assert (r->>'seconds_awarded')::integer=0, 'Replaying the same heartbeat timestamp must not award twice';
  assert (select total_xp=account_xp_before+15 from public.profiles where id=u);
  assert (select xp=pet_xp_before+15 from public.bf_companions where user_id=u and card_id=c);
  assert (select balance=coins_before+15 from public.bf_wallets where user_id=u);
  assert not exists(
    select 1
    from public.bf_coin_events
    where user_id=u and event_key='care:playpen:'||session_id::text||':15'
  ), 'Playpen coin rewards must not create coin-history entries';

  -- A long hidden/closed-tab gap is discarded; time resumes from the new server heartbeat.
  update public.bf_care_playpen_sessions set last_heartbeat_at=stamp where user_id=u;
  r:=public.bf_care_playpen_settle(u,session_id,stamp+interval '31 seconds');
  assert (r->>'seconds_awarded')::integer=0, 'A gap longer than 30 seconds must not accrue rewards';
  r:=public.bf_care_playpen_settle(u,session_id,stamp+interval '41 seconds');
  assert (r->>'seconds_awarded')::integer=10, 'A fresh heartbeat after a capped gap must resume normally';

  -- Crossing the two-hour active-play threshold grants one non-exclusive cosmetic.
  update public.bf_care_playpen_sessions
  set total_active_seconds=7190,next_cosmetic_seconds=7200,last_heartbeat_at=stamp+interval '41 seconds'
  where user_id=u;
  r:=public.bf_care_playpen_settle(u,session_id,stamp+interval '51 seconds');
  assert (r->>'seconds_awarded')::integer=10 and r->'cosmetic' is not null
    and (r->>'seconds_until_cosmetic')::integer=7200,
    format('Two hours in the Playpen should award one cosmetic and start the next timer: %s',r);
  source_id:=md5('care-playpen:'||u::text||':7200')::uuid;
  assert exists(
    select 1
    from public.bf_cosmetic_items item
    join public.bf_cosmetic_catalog catalog on catalog.key=item.key and catalog.kind=item.kind
    where item.user_id=u and item.source_exploration=source_id
      and not catalog.exclusive and catalog.key not in('outline-black','outline-white')
  ), 'The Playpen cosmetic must be a non-exclusive catalog item';

  -- Every passive reward has its own per-account, Eastern-day cap.
  update public.bf_care_playpen_daily_caps
  set eastern_date=(stamp at time zone 'America/New_York')::date,
      coins_awarded=9997,
      account_xp_awarded=9995,
      pet_xp_awarded=9999
  where user_id=u;
  select total_xp into account_xp_before from public.profiles where id=u;
  select xp into pet_xp_before from public.bf_companions where user_id=u and card_id=c;
  select balance into coins_before from public.bf_wallets where user_id=u;
  select total_active_seconds into v_active_seconds_before
  from public.bf_care_playpen_sessions where user_id=u;

  r:=public.bf_care_playpen_settle(u,session_id,stamp+interval '61 seconds');
  assert (r->>'seconds_awarded')::integer=5
    and (r->>'coins')::integer=3
    and (r->>'account_xp')::integer=5
    and (r->>'pet_xp')::integer=1,
    format('Each AFK reward should stop at its own 10,000 daily cap: %s',r);
  assert (r->>'total_active_seconds')::bigint=v_active_seconds_before+10,
    'Active Playpen time should keep advancing after reward caps are reached';
  assert (select total_xp=account_xp_before+5 from public.profiles where id=u);
  assert (select xp=pet_xp_before+1 from public.bf_companions where user_id=u and card_id=c);
  assert (select balance=coins_before+3 from public.bf_wallets where user_id=u);
  assert (select coins_awarded=10000 and account_xp_awarded=10000 and pet_xp_awarded=10000
    from public.bf_care_playpen_daily_caps where user_id=u);

  account_xp_before:=account_xp_before+5;
  pet_xp_before:=pet_xp_before+1;
  coins_before:=coins_before+3;
  r:=public.bf_care_playpen_settle(u,session_id,stamp+interval '71 seconds');
  assert (r->>'seconds_awarded')::integer=0
    and (r->>'coins')::integer=0
    and (r->>'account_xp')::integer=0
    and (r->>'pet_xp')::integer=0,
    'No AFK coins or XP should be granted after all daily caps are reached';
  assert (r->>'total_active_seconds')::bigint=v_active_seconds_before+20,
    'Cosmetic/playtime tracking should continue while capped';
  assert (select total_xp=account_xp_before from public.profiles where id=u);
  assert (select xp=pet_xp_before from public.bf_companions where user_id=u and card_id=c);
  assert (select balance=coins_before from public.bf_wallets where user_id=u);

  v_next_day_start:=(((stamp at time zone 'America/New_York')::date+1)::timestamp at time zone 'America/New_York');
  r:=public.bf_care_playpen_settle(u,session_id,v_next_day_start);
  assert (r->>'seconds_awarded')::integer=0,
    'A long overnight gap must still be discarded when the daily cap resets';
  r:=public.bf_care_playpen_settle(u,session_id,v_next_day_start+interval '10 seconds');
  assert (r->>'coins')::integer=10
    and (r->>'account_xp')::integer=10
    and (r->>'pet_xp')::integer=10,
    format('AFK rewards should resume after the next Eastern date begins: %s',r);
  assert (select eastern_date=(v_next_day_start at time zone 'America/New_York')::date
    and coins_awarded=10 and account_xp_awarded=10 and pet_xp_awarded=10
    from public.bf_care_playpen_daily_caps where user_id=u);
  assert has_function_privilege('authenticated','public.bf_care_playpen_action(text,jsonb)','EXECUTE');
  assert not has_function_privilege('authenticated','public.bf_care_playpen_settle(uuid,uuid,timestamptz)','EXECUTE');
  assert not has_table_privilege('authenticated','public.bf_care_playpen_sessions','SELECT');
  assert not has_table_privilege('authenticated','public.bf_care_playpen_daily_caps','SELECT');
  raise notice 'PASS: Playpen sessions honor per-account Eastern-day coin and XP caps, continue tracking active time, and preserve existing reward rules.';
end
$test$;
rollback;
