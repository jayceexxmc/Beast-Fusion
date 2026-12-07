begin;

do $$
declare
  uid uuid := 'f8190000-0000-4000-8000-000000000001';
  parent_a uuid;
  parent_c uuid;
  fusion_parent uuid;
  request_id uuid := gen_random_uuid();
  replay_request uuid := gen_random_uuid();
  ability_id text;
  created_fusion jsonb;
  replay_payload jsonb;
  replayed_result jsonb;
  coins_before integer;
  cells_before integer;
  fusion_parent_copies integer;
  animal_parent_copies integer;
begin
  insert into auth.users(id, email, raw_user_meta_data)
  values (uid, 'fusion-ingredient-exclusion@game.test', '{"username":"IngredientExclusion"}')
  on conflict (id) do nothing;
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('bf.golden_roll_suppressed', 'on', true);
  perform public.initialize_profile();

  insert into public.bf_wallets(user_id, balance)
  values (uid, 100000)
  on conflict (user_id) do update set balance = excluded.balance;
  insert into public.bf_care_wallets(user_id, fusion_cells)
  values (uid, 10)
  on conflict (user_id) do update set fusion_cells = excluded.fusion_cells;

  insert into public.cards(owner_id, name, element, power, category, rarity, copies, discovery_identity)
  values
    (uid, 'Ingredient Test Animal A', 'Air', 2, 'Animal', 'common', 5, 'fusion-ingredient-exclusion-a'),
    (uid, 'Ingredient Test Animal C', 'Earth', 4, 'Animal', 'common', 5, 'fusion-ingredient-exclusion-c');
  update public.cards
  set copies = 5
  where owner_id = uid
    and name in (
      'Ingredient Test Animal A',
      'Ingredient Test Animal C'
    );
  select id into parent_a from public.cards where owner_id = uid and name = 'Ingredient Test Animal A';
  select id into parent_c from public.cards where owner_id = uid and name = 'Ingredient Test Animal C';
  assert (select copies = 5 from public.cards where id = parent_a)
    and (select copies = 5 from public.cards where id = parent_c),
    format(
      'fixture Animals must retain 5 copies; found %s/%s',
      coalesce((select copies::text from public.cards where id = parent_a), 'missing'),
      coalesce((select copies::text from public.cards where id = parent_c), 'missing')
    );
  assert not exists (select 1 from public.bf_card_grades where card_id = any(array[parent_a, parent_c])),
    'fixture Animals must start without graded copies';

  created_fusion := public.bf_fusion_create(
    'Ingredient Test Fusion', 'Air', 'Earth', 4, array[parent_a, parent_c], null, false
  );
  fusion_parent := (created_fusion->'card'->>'id')::uuid;
  update public.cards set copies = 5 where id = fusion_parent;
  select id into ability_id
  from public.bf_complex_ability_catalog
  order by sort_order, id
  limit 1;
  assert ability_id is not null, 'the fixture needs an available Complex Mode ability';

  select balance into coins_before from public.bf_wallets where user_id = uid;
  select fusion_cells into cells_before from public.bf_care_wallets where user_id = uid;
  select copies into fusion_parent_copies from public.cards where id = fusion_parent;
  select copies into animal_parent_copies from public.cards where id = parent_a;

  begin
    perform public.bf_fusion_create(
      'Rejected Fusion Parent Test', 'Air', 'Earth', 4, array[fusion_parent, parent_a], null, false
    );
    raise exception 'The legacy create function accepted a Fusion ingredient';
  exception when others then
    if position('Every ingredient must be an Animal you own' in sqlerrm) = 0 then
      raise;
    end if;
  end;
  assert (select balance = coins_before from public.bf_wallets where user_id = uid),
    'rejecting a Fusion parent must not spend coins';
  assert (select fusion_cells = cells_before from public.bf_care_wallets where user_id = uid),
    'rejecting a Fusion parent must not spend Fusion Cells';
  assert (select copies = fusion_parent_copies from public.cards where id = fusion_parent)
    and (select copies = animal_parent_copies from public.cards where id = parent_a),
    'rejecting a Fusion parent must not consume card copies';

  begin
    perform public.bf_fusion_create_once_complex(
      request_id,
      'Rejected Mythic Upgrade Test',
      'Air',
      'Earth',
      4,
      array[fusion_parent, parent_a],
      null,
      false,
      null,
      true,
      ability_id
    );
    raise exception 'The Complex create function accepted a Fusion ingredient';
  exception when others then
    if position('Each saved Fusion ingredient' in sqlerrm) = 0 then
      raise;
    end if;
  end;
  assert (select balance = coins_before from public.bf_wallets where user_id = uid),
    'rejecting a stale Mythic request must happen before its coin debit';
  assert (select fusion_cells = cells_before from public.bf_care_wallets where user_id = uid),
    'rejecting a stale Complex request must not spend Fusion Cells';
  assert (select copies = fusion_parent_copies from public.cards where id = fusion_parent)
    and (select copies = animal_parent_copies from public.cards where id = parent_a),
    'rejecting a stale Complex request must not consume card copies';

  replay_payload := jsonb_build_object(
    'name', 'Previously completed request',
    'element', 'Air',
    'secondary_element', 'Earth',
    'power', 4,
    'parents', array[fusion_parent, parent_a],
    'image', null,
    'confirmed', false,
    'tertiary_element', null,
    'mythic_upgrade', false,
    'complex_ability_id', ability_id
  );
  insert into public.bf_fusion_create_requests(user_id, request_id, payload, result)
  values (uid, replay_request, replay_payload, created_fusion);
  replayed_result := public.bf_fusion_create_once_complex(
    replay_request,
    'Previously completed request',
    'Air',
    'Earth',
    4,
    array[fusion_parent, parent_a],
    null,
    false,
    null,
    false,
    ability_id
  );
  assert replayed_result = created_fusion,
    'an already completed request must replay its saved result before the new ingredient guard';
  assert (select balance = coins_before from public.bf_wallets where user_id = uid)
    and (select copies = fusion_parent_copies from public.cards where id = fusion_parent),
    'replaying an old request must not spend more coins or card copies';
end
$$;

rollback;
