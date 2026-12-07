\set ON_ERROR_STOP on
begin;

create or replace function public.bf_is_double_reward_weekend(p_at timestamptz default clock_timestamp())
returns boolean language sql immutable as $weekday$
  select false
$weekday$;

-- Stable choice lets the test prove that generating preloads does not grant
-- rewards and that a claim uses the saved choice rather than rolling again.
create or replace function public.bf_care_level_reward_roll(p_user uuid)
returns jsonb language sql security definer set search_path = public, pg_temp
as $roll$
  select jsonb_build_object('kind', 'coins', 'amount', 250)
$roll$;

do $test$
declare
  active_user uuid := gen_random_uuid();
  inactive_user uuid := gen_random_uuid();
  active_card uuid;
  slot_card uuid;
  inactive_card uuid;
  result jsonb;
  active_balance bigint;
  active_account_xp bigint;
  active_cells bigint;
  active_card_copies integer;
begin
  insert into auth.users(id, email, raw_user_meta_data)
  values
    (active_user, active_user::text || '@care-preload.test', jsonb_build_object('username', 'CarePreload' || left(active_user::text, 8))),
    (inactive_user, inactive_user::text || '@care-preload.test', jsonb_build_object('username', 'CareInactive' || left(inactive_user::text, 8)));

  perform set_config('request.jwt.claim.sub', active_user::text, true);
  perform public.initialize_profile();
  select id into active_card
  from public.cards
  where owner_id = active_user and copies > 0 and category = 'Animal'
  order by id limit 1;
  select id into slot_card
  from public.cards
  where owner_id = active_user and copies > 0 and category = 'Animal' and id <> active_card
  order by id limit 1;
  assert active_card is not null and slot_card is not null;
  perform public.bf_care_action('select', jsonb_build_object('card_id', active_card, 'request_id', gen_random_uuid()));
  perform public.bf_care_action('assign_slot', jsonb_build_object(
    'slot_number', 2, 'card_id', slot_card, 'request_id', gen_random_uuid()
  ));

  update public.bf_companions
  set level = 1,
      xp = public.bf_care_xp_needed(1) + public.bf_care_xp_needed(2) + 10,
      last_tick = clock_timestamp(),
      hunger_updated_at = clock_timestamp()
  where user_id = active_user and card_id = active_card;
  update public.bf_companions
  set level = 1, xp = public.bf_care_xp_needed(1) + 10,
      last_tick = clock_timestamp(), hunger_updated_at = clock_timestamp()
  where user_id = active_user and card_id = slot_card;
  result := public.bf_record_care_level_preload_activity();
  assert (result->>'recorded')::boolean, 'The signed-in activity RPC should record recent usage';

  perform set_config('request.jwt.claim.sub', inactive_user::text, true);
  perform public.initialize_profile();
  select id into inactive_card
  from public.cards
  where owner_id = inactive_user and copies > 0 and category = 'Animal'
  order by id limit 1;
  assert inactive_card is not null;
  perform public.bf_care_action('select', jsonb_build_object('card_id', inactive_card, 'request_id', gen_random_uuid()));
  update public.bf_companions
  set level = 1, xp = public.bf_care_xp_needed(1) + 10,
      last_tick = clock_timestamp(), hunger_updated_at = clock_timestamp()
  where user_id = inactive_user and card_id = inactive_card;
  insert into public.bf_care_level_preload_activity(user_id, last_active_at)
  values(inactive_user, clock_timestamp() - interval '25 hours');

  perform set_config('request.jwt.claim.sub', active_user::text, true);
  select balance into active_balance from public.bf_wallets where user_id = active_user;
  select total_xp into active_account_xp from public.profiles where id = active_user;
  select fusion_cells into active_cells from public.bf_care_wallets where user_id = active_user;
  select copies into active_card_copies from public.cards where id = active_card;

  result := public.bf_preload_recent_care_level_rewards(5);
  assert (result->>'attempted')::integer = 1, 'Only the recently active player should be scanned';
  assert (result->>'preloaded')::integer = 3, 'Every currently claimable level for both assigned pets should be prepared';
  assert (select count(*) = 2 from public.bf_care_level_reward_preloads where user_id = active_user and card_id = active_card);
  assert (select count(*) = 1 from public.bf_care_level_reward_preloads where user_id = active_user and card_id = slot_card);
  assert not exists(select 1 from public.bf_care_level_reward_preloads where user_id = inactive_user);
  assert (select last_preload_attempt_at is null from public.bf_care_level_preload_activity where user_id = inactive_user);
  assert has_function_privilege('authenticated', 'public.bf_record_care_level_preload_activity()', 'execute');
  assert not has_function_privilege('authenticated', 'public.bf_preload_recent_care_level_rewards(integer)', 'execute'),
    'Players must not be able to run the background preloader directly';

  assert active_balance = (select balance from public.bf_wallets where user_id = active_user),
    'Preloading must not change a player’s coin balance';
  assert (select total_xp = active_account_xp from public.profiles where id = active_user),
    'Preloading must not grant account XP';
  assert (select fusion_cells = active_cells from public.bf_care_wallets where user_id = active_user),
    'Preloading must not grant Fusion Cells';
  assert (select copies = active_card_copies from public.cards where id = active_card),
    'Preloading must not grant cards';
  assert (select count(*) = 0 from public.bf_crate_inventory where user_id = active_user),
    'Preloading must not grant crate inventory';

  -- If the cached choice is not consumed, this fallback intentionally fails.
  execute $ddl$
    create or replace function public.bf_care_level_loot_before_preloads(p_user uuid, p_request uuid)
    returns jsonb language plpgsql security definer set search_path = public, pg_temp
    as $fallback$
    begin
      raise exception 'A ready cached reward unexpectedly used the old random path';
    end
    $fallback$
  $ddl$;

  result := public.bf_care_claim_levels('claim_level', jsonb_build_object(
    'level', 1, 'claim_all', false, 'request_id', gen_random_uuid()
  ));
  assert (result#>>'{event,level_rewards,0,reward,kind}') = 'coins';
  assert (result#>>'{event,level_rewards,0,reward,coins}')::integer = 250;
  assert not exists(
    select 1 from public.bf_care_level_reward_preloads
    where user_id = active_user and card_id = active_card and reward_level = 2
  ), 'Claiming a level must consume its prepared reward';
  assert (select balance = active_balance + 250 from public.bf_wallets where user_id = active_user),
    'The cached reward must be granted at claim time';

  result := public.bf_care_claim_levels('claim_slot_level', jsonb_build_object(
    'slot_number', 2, 'level', 1, 'claim_all', false, 'request_id', gen_random_uuid()
  ));
  assert (result#>>'{event,level_rewards,0,reward,kind}') = 'coins';
  assert not exists(
    select 1 from public.bf_care_level_reward_preloads
    where user_id = active_user and card_id = slot_card and reward_level = 2
  ), 'Slot claims must consume the matching pet’s prepared reward';

  raise notice 'PASS: active pets are preloaded without early grants; inactive accounts are skipped; active and slot claims consume the cached outcomes.';
end
$test$;

rollback;
