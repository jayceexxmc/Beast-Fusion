\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database() <> 'beast_fusion_test' then
    raise exception 'Disposable test database required';
  end if;
end $$;

do $test$
declare
  uid uuid := gen_random_uuid();
  teammate uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  reward_key text := 'human-match-weekend:' || gen_random_uuid()::text;
  raid_key text := 'human-room-raid:' || gen_random_uuid()::text;
  bot_raid_key text := 'bot-room-raid:' || gen_random_uuid()::text;
  scaled bigint;
  balance_after bigint;
  xp_before bigint;
  raid_xp_before bigint;
  bot_xp_before bigint;
begin
  assert public.bf_human_match_reward_multiplier(uid, null) = 1;
  assert public.bf_human_match_reward_multiplier(uid, array[uid]) = 1;
  assert public.bf_human_match_reward_multiplier(uid, array[uid, uid]) = 1;
  assert public.bf_human_match_reward_multiplier(uid, array[uid, teammate]) = 2;
  assert public.bf_human_match_reward_multiplier(outsider, array[uid, teammate]) = 1;
  assert public.bf_human_match_reward_multiplier(uid, array[uid, teammate, null, null]) = 2,
    'Bot or empty seats must not count as human participants';
  assert public.bf_human_match_reward_multiplier(teammate, array[uid, teammate, null, null]) = 2,
    'Both human teammates in a mixed team room qualify';
  assert public.bf_human_match_positive_reward(uid, array[uid], 25) = 25,
    'Solo and bot-only rewards retain their base amount';
  assert public.bf_human_match_positive_reward(uid, array[uid, teammate], 25) = 50,
    'Human match positive reward doubles once';
  assert public.bf_human_match_positive_reward(uid, array[uid, teammate], 0) = 0;
  assert public.bf_human_match_positive_reward(uid, array[uid, teammate], -25) = -25,
    'Negative coin outcomes must never receive the human multiplier';
  assert has_function_privilege('service_role',
    'public.bf_human_match_reward_multiplier(uuid,uuid[])', 'EXECUTE');
  assert not has_function_privilege('authenticated',
    'public.bf_human_match_reward_multiplier(uuid,uuid[])', 'EXECUTE');
  assert has_function_privilege('service_role',
    'public.bf_human_match_positive_reward(uuid,uuid[],bigint)', 'EXECUTE');
  assert not has_function_privilege('authenticated',
    'public.bf_human_match_positive_reward(uuid,uuid[],bigint)', 'EXECUTE');

  insert into auth.users(id, email, raw_user_meta_data)
  values (uid, 'human-match-' || uid || '@test.invalid', jsonb_build_object('username', 'HumanMatchQA'));
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform public.initialize_profile();

  -- Freeze the weekend check inside this rollback-only test so the same
  -- assertions run on weekdays and weekends.
  create or replace function public.bf_is_double_reward_weekend(p_at timestamptz default clock_timestamp())
  returns boolean
  language sql
  stable
  set search_path = pg_catalog, pg_temp
  as $weekend$ select true $weekend$;

  scaled := public.bf_human_match_positive_reward(uid, array[uid, teammate], 25);
  perform public.bf_credit_coins(
    uid,
    reward_key,
    'match',
    scaled::integer,
    jsonb_build_object('human_match_multiplier', 2, 'base_coin_reward', 25)
  );
  assert (select amount = 100 from public.bf_coin_events where user_id = uid and event_key = reward_key),
    'A positive human match coin reward stacks 2x human and 2x weekend to 4x';
  select balance into balance_after from public.bf_wallets where user_id = uid;
  perform public.bf_credit_coins(
    uid,
    reward_key,
    'match',
    scaled::integer,
    jsonb_build_object('human_match_multiplier', 2, 'base_coin_reward', 25)
  );
  assert (select count(*) = 1 from public.bf_coin_events where user_id = uid and event_key = reward_key),
    'A settlement retry must not duplicate the reward event';
  assert (select balance = balance_after from public.bf_wallets where user_id = uid),
    'A settlement retry must not credit coins twice';

  select total_xp into xp_before from public.profiles where id = uid;
  update public.profiles
  set total_xp = total_xp + public.bf_human_match_positive_reward(uid, array[uid, teammate], 25)
  where id = uid;
  assert (select total_xp = xp_before + 100 from public.profiles where id = uid),
    'Positive account XP stacks 2x human and 2x weekend to 4x';

  -- Human co-op raids regain the weekend coin/account-XP factor while their
  -- companion XP remains excluded from the raid weekend bonus.
  perform public.bf_credit_coins(
    uid,
    raid_key,
    'match',
    scaled,
    jsonb_build_object('raid', true, 'human_match_multiplier', 2, 'base_coin_reward', 25)
  );
  assert (select amount = 100 from public.bf_coin_events
    where user_id = uid and event_key = raid_key),
    'A qualifying human co-op raid stacks to 4x on Double Weekend';
  assert current_setting('bf.weekend_skip_account_xp', true) = 'false',
    'Human co-op account XP remains weekend-eligible';
  assert current_setting('bf.weekend_skip_pet_xp', true) = 'true',
    'Pet XP remains excluded from the raid weekend bonus';
  select total_xp into raid_xp_before from public.profiles where id = uid;
  update public.profiles
  set total_xp = total_xp + public.bf_human_match_positive_reward(uid, array[uid, teammate], 25)
  where id = uid;
  assert (select total_xp = raid_xp_before + 100 from public.profiles where id = uid),
    'Qualifying human co-op account XP stacks to 4x during Double Weekend';

  perform public.bf_credit_coins(
    uid,
    bot_raid_key,
    'match',
    public.bf_human_match_positive_reward(uid, array[uid], 25),
    jsonb_build_object('raid', true)
  );
  assert (select amount = 25 from public.bf_coin_events
    where user_id = uid and event_key = bot_raid_key),
    'A solo/bot raid keeps its existing non-weekend payout';
  assert current_setting('bf.weekend_skip_account_xp', true) = 'true',
    format('Bot-only raid account XP should remain skipped, got %s',
      current_setting('bf.weekend_skip_account_xp', true));
  assert current_setting('bf.weekend_skip_pet_xp', true) = 'true',
    format('Bot-only raid pet XP should remain skipped, got %s',
      current_setting('bf.weekend_skip_pet_xp', true));
  select total_xp into bot_xp_before from public.profiles where id = uid;
  update public.profiles
  set total_xp = total_xp + 25
  where id = uid;
  assert (select total_xp = bot_xp_before + 25 from public.profiles where id = uid),
    'Bot-only raid account XP retains its existing weekend exemption';
end
$test$;
rollback;
