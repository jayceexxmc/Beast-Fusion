\set ON_ERROR_STOP on
begin;

create or replace function public.bf_crate_config(p_key text)
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $test_config$
  select jsonb_build_object(
    'available', exists (
      select 1 from public.bf_crate_types crate
      where crate.key = p_key and crate.enabled
    ),
    'name', 'Test crate'
  )
$test_config$;

do $test$
declare
  test_user uuid := gen_random_uuid();
  test_card uuid;
  test_request uuid := gen_random_uuid();
  test_crate_key text;
  quantity_before integer;
  quantity_after integer;
  result jsonb;
begin
  insert into auth.users(id, email, raw_user_meta_data)
  values (
    test_user,
    test_user::text || '@care-crate-claim.test',
    jsonb_build_object('username', 'CareCrate' || left(test_user::text, 8))
  );

  perform set_config('request.jwt.claim.sub', test_user::text, true);
  perform public.initialize_profile();
  select card.id into test_card
  from public.cards card
  where card.owner_id = test_user and card.copies > 0 and card.category = 'Animal'
  order by card.id
  limit 1;
  assert test_card is not null, 'The test profile needs an owned Animal card';

  perform public.bf_care_action('select', jsonb_build_object(
    'card_id', test_card,
    'request_id', gen_random_uuid()
  ));
  update public.bf_companions
  set level = 1,
      xp = public.bf_care_xp_needed(1) + 10,
      last_tick = clock_timestamp(),
      hunger_updated_at = clock_timestamp()
  where user_id = test_user and card_id = test_card;
  assert found, 'The active pet needs a Care Den companion record';

  select crate.key into test_crate_key
  from public.bf_crate_types crate
  where crate.enabled
  order by crate.key
  limit 1;
  assert test_crate_key is not null, 'The fixture needs an available crate reward';

  insert into public.bf_care_level_reward_preloads(user_id, card_id, reward_level, reward)
  values (
    test_user,
    test_card,
    2,
    jsonb_build_object('kind', 'crate', 'crate_key', test_crate_key)
  );
  select coalesce(sum(inventory.quantity), 0)::integer into quantity_before
  from public.bf_crate_inventory inventory
  where inventory.user_id = test_user and inventory.crate_key = test_crate_key;

  result := public.bf_care_claim_levels('claim_level', jsonb_build_object(
    'level', 1,
    'claim_all', false,
    'request_id', test_request
  ));
  assert (result#>>'{event,level_rewards,0,reward,kind}') = 'crate',
    'A cached crate reward must complete the Care Den level claim';
  assert (result#>>'{event,level_rewards,0,reward,crate_key}') = test_crate_key,
    'The claim must preserve its prepared crate type';

  select coalesce(sum(inventory.quantity), 0)::integer into quantity_after
  from public.bf_crate_inventory inventory
  where inventory.user_id = test_user and inventory.crate_key = test_crate_key;
  assert quantity_after = quantity_before + 1, 'The claim must award the crate once';

  result := public.bf_care_claim_levels('claim_level', jsonb_build_object(
    'level', 1,
    'claim_all', false,
    'request_id', test_request
  ));
  select coalesce(sum(inventory.quantity), 0)::integer into quantity_after
  from public.bf_crate_inventory inventory
  where inventory.user_id = test_user and inventory.crate_key = test_crate_key;
  assert quantity_after = quantity_before + 1,
    'Retrying the same claim request must not award the crate twice';

  raise notice 'PASS: a cached crate reward completes once and the same request is idempotent.';
end
$test$;

rollback;
