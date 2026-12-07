begin;
do $$
declare
  uid uuid := 'f6930000-0000-4000-8000-000000000002';
  parent_a uuid;
  parent_b uuid;
  parent_c uuid;
  parent_d uuid;
  first_result jsonb;
  duplicate_result jsonb;
  complex_result jsonb;
  complex_replay jsonb;
  request_id uuid := gen_random_uuid();
  ability_options jsonb;
  ability_id text;
  first_card_id uuid;
  first_bonus integer;
begin
  insert into auth.users(id, email, raw_user_meta_data)
  values (uid, 'fusion-bonus-after@example.test', jsonb_build_object('username', 'FusionBonusAfter'))
  on conflict (id) do nothing;
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform public.initialize_profile();
  insert into public.bf_care_wallets(user_id, fusion_cells)
  values (uid, 10)
  on conflict (user_id) do update set fusion_cells = excluded.fusion_cells;

  assert (
    select fusion_bonus is null
    from public.cards
    where owner_id = 'f6930000-0000-4000-8000-000000000001'
      and name = 'Pre-migration Fusion Bonus Fixture'
  ), 'the migration must not backfill or alter existing Fusion cards';

  insert into public.bf_wallets(user_id, balance)
  values (uid, 100000)
  on conflict (user_id) do update set balance = excluded.balance;

  insert into public.cards(owner_id, name, element, power, category, rarity, copies, discovery_identity)
  values
    (uid, 'Fusion Bonus Parent A', 'Air', 2, 'Animal', 'common', 5, 'fusion-bonus-test-a'),
    (uid, 'Fusion Bonus Parent B', 'Water', 3, 'Animal', 'common', 5, 'fusion-bonus-test-b'),
    (uid, 'Complex Bonus Parent A', 'Earth', 2, 'Animal', 'common', 5, 'fusion-bonus-complex-a'),
    (uid, 'Complex Bonus Parent B', 'Water', 3, 'Animal', 'common', 5, 'fusion-bonus-complex-b');

  select id into parent_a from public.cards
  where owner_id = uid and discovery_identity = 'fusion-bonus-test-a';
  select id into parent_b from public.cards
  where owner_id = uid and discovery_identity = 'fusion-bonus-test-b';
  select id into parent_c from public.cards
  where owner_id = uid and discovery_identity = 'fusion-bonus-complex-a';
  select id into parent_d from public.cards
  where owner_id = uid and discovery_identity = 'fusion-bonus-complex-b';

  first_result := public.bf_fusion_create('First Fusion Bonus Test', 'Air', 'Water', 2, array[parent_a, parent_b], null, false);
  first_card_id := (first_result->'card'->>'id')::uuid;
  first_bonus := (first_result->'card'->>'fusion_bonus')::integer;
  assert first_bonus between 1 and 6, 'a newly created Fusion must receive a stored D6 bonus';

  duplicate_result := public.bf_fusion_create('Duplicate Fusion Bonus Test', 'Air', 'Water', 3, array[parent_a, parent_b], null, true);
  assert (duplicate_result->'card'->>'id')::uuid <> first_card_id,
    'a confirmed duplicate recipe must remain a separate Fusion record';
  assert (duplicate_result->'card'->>'fusion_bonus')::integer between 1 and 6,
    'a duplicate Fusion must receive its own stored bonus';
  assert (select fusion_bonus = first_bonus from public.cards where id = first_card_id),
    'creating a duplicate recipe must not change the first Fusion bonus';

  ability_options := public.bf_complex_fusion_ability_options(request_id, array[parent_c, parent_d]);
  ability_id := ability_options->0->>'ability_id';
  complex_result := public.bf_fusion_create_once_complex(
    request_id,
    'Idempotent Fusion Bonus Test',
    'Earth',
    'Water',
    4,
    array[parent_c, parent_d],
    null,
    false,
    null,
    false,
    ability_id
  );
  complex_replay := public.bf_fusion_create_once_complex(
    request_id,
    'Idempotent Fusion Bonus Test',
    'Earth',
    'Water',
    4,
    array[parent_c, parent_d],
    null,
    false,
    null,
    false,
    ability_id
  );
  assert (complex_result->'card'->>'fusion_bonus')::integer between 1 and 6,
    'the Complex Fusion creation route must store a D6 bonus';
  assert complex_replay = complex_result,
    'retrying the same request must return its original Fusion Bonus without rerolling';
  assert position(
    '''fusionBonus'', c.fusion_bonus'
    in pg_get_functiondef('public.bf_complex_match_deck_cards(uuid,uuid)'::regprocedure)
  ) > 0, 'saved player decks must pass Fusion Bonuses into match setup';
  assert position(
    '''fusionBonus'', v_card.fusion_bonus'
    in pg_get_functiondef('public.bf_complex_match_bot_cards(uuid,uuid)'::regprocedure)
  ) > 0, 'bot decks must pass Fusion Bonuses into match setup';
  assert position(
    'snap->>''category'' <> ''Fusion'''
    in pg_get_functiondef('public.bf_trade_settle(uuid,uuid,boolean,uuid)'::regprocedure)
  ) > 0, 'trading must not merge different Fusion Bonus rolls into one copy stack';
end
$$;
rollback;
