begin;

do $test$
declare
  player_id uuid:=gen_random_uuid();
  target_week date:=public.bf_ranked_week_start(clock_timestamp())-14;
  level_id uuid;
  run_id uuid:=gen_random_uuid();
  message_id uuid;
  state_value jsonb;
  balance_before bigint;
  balance_after bigint;
  settled_count integer;
  reward_count integer;
  announcement_count integer;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(player_id,player_id::text||'@peggle-weekly.test','{"username":"PeggleWeeklyQA"}');
  perform set_config('request.jwt.claim.sub',player_id::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(player_id,0) on conflict(user_id) do nothing;

  update public.bf_peggle_weekly_reward_config
  set first_week=target_week where singleton;

  insert into public.bf_peggle_runs(id,user_id,status,current_streak,run_score,level_number,created_at,ended_at)
  values(
    run_id,player_id,'closed',0,4321,1,
    (target_week::timestamp at time zone 'America/New_York')+interval '1 hour',
    (target_week::timestamp at time zone 'America/New_York')+interval '2 hours'
  );
  insert into public.bf_peggle_levels(
    run_id,user_id,request_id,level_number,seed,score,balls_remaining,
    orange_remaining,status,started_at,ended_at
  ) values(
    run_id,player_id,'peggle-weekly-reward-fixture',1,'peggle-weekly-seed',
    4321,0,3,'lost',
    (target_week::timestamp at time zone 'America/New_York')+interval '1 hour',
    (target_week::timestamp at time zone 'America/New_York')+interval '2 hours'
  ) returning id into level_id;

  assert not (public.bf_peggle_weekly_reward_state(player_id,target_week)->>'weekly_rewards_active')::boolean,
    'Placement rewards must remain locked below 100 registered profiles';
  assert (public.bf_peggle_weekly_reward_state(player_id,target_week)->>'weekly_reward_threshold')::integer=100,
    'The Beast Peggle placement reward threshold must be 100 profiles';

  select balance into balance_before from public.bf_wallets where user_id=player_id;
  perform public.bf_peggle_weekly_reward_settle();

  assert exists(
    select 1 from public.bf_minigame_weeks
    where game='beast-peggle' and week_start=target_week and settled_at is not null
      and weekly_rewards_active=false and registered_players_at_settlement<100
  ),'The week should settle with a locked-prize snapshot below the player threshold';
  select count(*) into settled_count from public.bf_inbox_recipients r
  join public.bf_inbox_messages m on m.id=r.message_id
  where r.user_id=player_id and m.request_payload->>'source'='weekly_minigame_consolation'
    and m.request_payload->>'game'='beast-peggle'
    and m.request_payload->>'week_start'=target_week::text;
  assert settled_count=1,'A completed level should receive one consolation Inbox message';
  select count(*) into reward_count from public.bf_minigame_weekly_prizes
  where game='beast-peggle' and week_start=target_week;
  assert reward_count=0,'A locked week must not create placement prizes';
  select count(*) into announcement_count from public.bf_inbox_messages
  where request_payload->>'source'='weekly_leaderboard_results'
    and request_payload->>'game'='beast-peggle'
    and request_payload->>'week_start'=target_week::text;
  assert announcement_count=1,'Settled standings should be announced to all players';

  state_value:=public.bf_peggle_weekly_reward_state(player_id,target_week);
  assert (state_value->>'weekly_reward_position')::integer=1,
    'The personal weekly position should use the highest completed level score';
  assert (state_value->'weekly_reward'->>'coins')::integer=2000,
    'A player in a locked week should see the 2,000-coin consolation reward';
  assert not (state_value->>'weekly_reward_claimed')::boolean,
    'The Inbox reward should remain unclaimed until the player claims it';

  select m.id into message_id from public.bf_inbox_messages m
  join public.bf_inbox_recipients r on r.message_id=m.id and r.user_id=player_id
  where m.request_payload->>'source'='weekly_minigame_consolation'
    and m.request_payload->>'game'='beast-peggle'
    and m.request_payload->>'week_start'=target_week::text;
  perform public.bf_inbox_claim(message_id);
  perform public.bf_inbox_claim(message_id);
  select balance into balance_after from public.bf_wallets where user_id=player_id;
  assert balance_after=balance_before+2000,'Claiming again must not award compensation coins twice';
  assert (public.bf_peggle_weekly_reward_state(player_id,target_week)->>'weekly_reward_claimed')::boolean,
    'The reward state should reflect the claimed Inbox consolation';

  perform public.bf_peggle_weekly_reward_settle();
  select count(*) into settled_count from public.bf_inbox_recipients r
  join public.bf_inbox_messages m on m.id=r.message_id
  where r.user_id=player_id and m.request_payload->>'source'='weekly_minigame_consolation'
    and m.request_payload->>'game'='beast-peggle'
    and m.request_payload->>'week_start'=target_week::text;
  assert settled_count=1,'Retrying settlement must not send a second consolation message';

  assert (public.bf_peggle_state_with_rewards(player_id)->>'weekly_reward_threshold')::integer=100,
    'The state API wrapper should include reward status for the active week';
  raise notice 'PASS: Beast Peggle rewards remain locked below 100, consolation is exactly-once, and weekly results are announced.';
end
$test$;

rollback;
