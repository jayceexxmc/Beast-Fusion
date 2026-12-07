\set ON_ERROR_STOP on
begin;

do $test$
declare
  test_user_id uuid := gen_random_uuid();
  test_treasure_id uuid := gen_random_uuid();
  test_one_of_one_id uuid := gen_random_uuid();
  test_reward jsonb;
  test_catalog jsonb;
  test_encounters text;
  test_settlement text;
  test_summary text;
begin
  insert into auth.users(id, email, raw_user_meta_data)
  values (test_user_id, test_user_id::text || '@rogue-treasure.test', '{"username":"RogueTreasureQA"}');
  perform set_config('request.jwt.claim.sub', test_user_id::text, true);
  perform public.initialize_profile();

  insert into public.bf_treasure_catalog(id, name, rarity, image_path, sell_value, active)
  values (test_treasure_id, 'Rogue Treasure Fixture', 'common', 'admin/fixture/rogue-treasure.png', 50, true);
  insert into public.bf_treasure_catalog(id, name, rarity, image_path, sell_value, active)
  values (test_one_of_one_id, 'Rogue Unique Treasure Fixture', 'one_of_one', 'admin/fixture/rogue-unique.png', 100, true);

  assert public.bf_roguelite_bot_treasure_chance() = 0.10::numeric,
    'Each generated opponent should have a 10 percent treasure chance';
  test_catalog := public.bf_roguelite_random_treasure_reward();
  assert test_catalog->>'id' = test_treasure_id::text,
    'The random reward should select an active treasure using the available Wild rarity pool';
  assert test_catalog->>'rarity' <> 'one_of_one',
    'Rogue Run bonus drops must preserve the exploration-only one-of-one chance';

  test_reward := public.bf_roguelite_grant_treasure(test_user_id, test_catalog);
  assert test_reward->>'id' = test_treasure_id::text;
  assert test_reward->>'name' = 'Rogue Treasure Fixture';
  assert (select inventory.quantity = 1
    from public.bf_treasure_inventory inventory
    where inventory.user_id = test_user_id and inventory.treasure_id = test_treasure_id);
  begin
    perform public.bf_roguelite_grant_treasure(test_user_id,
      jsonb_build_object('id', test_one_of_one_id));
    raise exception 'Rogue Run granted a 1/1 treasure';
  exception when raise_exception then
    if sqlerrm = 'Rogue Run granted a 1/1 treasure' then raise; end if;
    assert sqlerrm = '1/1 treasures are exclusive to Care Den exploration';
  end;
  assert not exists(select 1 from public.bf_treasure_inventory
    where treasure_id = test_one_of_one_id);

  select pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure) into test_encounters;
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure) into test_settlement;
  select pg_get_functiondef('public.bf_roguelite_battle_rp_summary(uuid,uuid)'::regprocedure) into test_summary;
  assert strpos(test_encounters, 'roguelite_bot_treasure_bonus_836') > 0,
    'Opponent generation must include the independent treasure bonus roll';
  assert strpos(test_encounters, 'bf_roguelite_bot_treasure_chance') > 0,
    'Opponent generation must use the configured 10 percent chance';
  assert strpos(test_encounters, 'treasure_reward') > 0,
    'Opponent choices must save the possible treasure';
  assert strpos(test_settlement, 'bf_roguelite_grant_treasure') > 0,
    'Battle settlement must grant a treasure reward';
  assert strpos(test_settlement, 'treasure_reward') > 0,
    'Battle settlement must persist the awarded treasure';
  assert strpos(test_summary, 'treasure_reward') > 0,
    'The battle reward summary must include the awarded treasure';

  assert not has_function_privilege('authenticated', 'public.bf_roguelite_grant_treasure(uuid,jsonb)', 'EXECUTE');
  assert not has_function_privilege('anon', 'public.bf_roguelite_random_treasure_reward()', 'EXECUTE');
  raise notice 'PASS: Rogue Run rolls a 10 percent bonus treasure, grants it on victory, and exposes the saved reward.';
end
$test$;

rollback;
