\set ON_ERROR_STOP on
begin;

insert into auth.users(id, email, raw_user_meta_data)
values
  ('83100000-0000-0000-0000-000000000001', 'treasure-player@game.test', '{"username":"TreasurePlayer"}'),
  ('83100000-0000-0000-0000-000000000002', 'treasure-other@game.test', '{"username":"TreasureOther"}'),
  ('83100000-0000-0000-0000-000000000003', 'treasure-admin@game.test', '{"username":"TreasureAdmin"}');
select set_config('request.jwt.claim.sub', '83100000-0000-0000-0000-000000000001', true);
select public.initialize_profile();
select set_config('request.jwt.claim.sub', '83100000-0000-0000-0000-000000000002', true);
select public.initialize_profile();
select set_config('request.jwt.claim.sub', '83100000-0000-0000-0000-000000000003', true);
select public.initialize_profile();
select public.bf_admin_grant('83100000-0000-0000-0000-000000000003');

do $test$
declare
  player uuid := '83100000-0000-0000-0000-000000000001';
  other_player uuid := '83100000-0000-0000-0000-000000000002';
  admin_user uuid := '83100000-0000-0000-0000-000000000003';
  common_id uuid;
  unique_id uuid;
  favorite_ids uuid[];
  state_value jsonb;
  memory_value jsonb;
  snapshot_value jsonb;
  reward_value jsonb;
  retry_value jsonb;
  sale_value jsonb;
  retry_sale jsonb;
  sale_request uuid := '83100000-0000-0000-0000-000000000010';
  unique_sale_request uuid := '83100000-0000-0000-0000-000000000014';
  balance_before bigint;
  balance_after bigint;
  revision_before bigint;
  cosmetic_key text;
  caught boolean;
begin
  assert public.bf_care_treasure_trip_chance('short', 5) = 5;
  assert public.bf_care_treasure_trip_chance('long', 20) = 10;
  assert public.bf_care_treasure_trip_chance('deep', 45) = 15;
  assert public.bf_care_treasure_trip_chance('level_40', 90) = 20;
  assert public.bf_care_treasure_trip_chance('level_50', 150) = 25;
  assert public.bf_care_treasure_trip_chance('level_60', 210) = 30;
  assert public.bf_care_treasure_trip_chance('level_70', 270) = 35;
  assert public.bf_care_treasure_trip_chance('level_80', 330) = 40;
  assert public.bf_care_treasure_trip_chance('level_90', 390) = 45;
  assert public.bf_care_treasure_trip_chance('level_100', 450) = 50;
  assert public.bf_care_treasure_trip_chance(null, 10) = 5;
  assert public.bf_care_treasure_trip_chance(null, 30) = 10;
  assert position(
    'event_value->>''kind'' = ''injury'''
    in pg_get_functiondef('public.bf_care_exploration_action(text,jsonb)'::regprocedure)
  ) > 0;

  select revision into revision_before from public.bf_catalog_memory_revision where singleton;
  insert into public.bf_treasure_catalog(name, rarity, image_path, sell_value, active)
  values ('Test Common Treasure', 'common', 'admin/treasure-test/common.png', 37, true)
  returning id into common_id;
  insert into public.bf_treasure_catalog(name, rarity, image_path, sell_value, active)
  values ('Test Unique Treasure', 'one_of_one', 'admin/treasure-test/unique.png', 100, true)
  returning id into unique_id;
  assert (select revision > revision_before from public.bf_catalog_memory_revision where singleton);
  select revision into revision_before from public.bf_catalog_memory_revision where singleton;
  update public.bf_treasure_catalog set name = 'Test Unique Treasure Updated' where id = unique_id;
  assert (select revision > revision_before from public.bf_catalog_memory_revision where singleton);
  select key into cosmetic_key from public.bf_cosmetic_catalog order by key limit 1;
  assert cosmetic_key is not null;
  select revision into revision_before from public.bf_catalog_memory_revision where singleton;
  update public.bf_cosmetic_catalog set name = name where key = cosmetic_key;
  assert (select revision > revision_before from public.bf_catalog_memory_revision where singleton);
  update public.bf_crate_types
  set rarity_weights = array[6250,2300,800,400,50,200]
  where key = 'wild';
  assert found;

  -- The trip chance, rarity draw, and 1/1 draw are independent. A short-trip
  -- common reward can be retried without rerolling or duplicating inventory.
  reward_value := public.bf_care_treasure_award(
    player, '83100000-0000-0000-0000-000000000011', 'trip-common',
    'short', 5, 0, 0, 0.5
  );
  assert jsonb_array_length(reward_value) = 1;
  assert reward_value->0->>'id' = common_id::text;
  retry_value := public.bf_care_treasure_award(
    player, '83100000-0000-0000-0000-000000000011', 'trip-common',
    'short', 5, 0.99, 0.99, 0.0001
  );
  assert retry_value = reward_value;
  assert (select quantity = 1 from public.bf_treasure_inventory
    where user_id = player and treasure_id = common_id);

  -- A 1/1 is awarded once globally and cannot be reissued after the first claim.
  perform public.bf_care_treasure_award(
    player, '83100000-0000-0000-0000-000000000012', 'trip-unique',
    'short', 5, 0.5, 0.5, 0.0001
  );
  assert (select count(*) = 1 and bool_and(treasure_id = unique_id)
    from public.bf_treasure_one_of_one_claims);
  assert (select quantity = 1 from public.bf_treasure_inventory
    where user_id = player and treasure_id = unique_id);
  perform set_config('request.jwt.claim.sub', player::text, true);
  perform public.bf_treasure_sell(unique_id, 1, unique_sale_request);
  assert not exists(select 1 from public.bf_treasure_inventory
    where treasure_id = unique_id and quantity > 0);
  assert exists(select 1 from public.bf_treasure_one_of_one_claims
    where treasure_id = unique_id and user_id = player);
  reward_value := public.bf_care_treasure_award(
    other_player, '83100000-0000-0000-0000-000000000013', 'trip-no-second-unique',
    'short', 5, 0.5, 0.5, 0
  );
  assert jsonb_array_length(reward_value) = 0;
  assert (select count(*) = 1 from public.bf_treasure_one_of_one_claims);
  assert not exists(select 1 from public.bf_treasure_inventory
    where user_id = other_player and treasure_id = unique_id);

  -- Favorites only accept owned items and the public profile exposes the chosen
  -- five; an over-cap request fails without replacing the previous shelf.
  insert into public.bf_treasure_catalog(name, rarity, image_path, sell_value, active)
  select 'Favorite test treasure ' || n, 'common', 'admin/treasure-test/favorite-' || n || '.png', 5, true
  from generate_series(1, 5) n;
  insert into public.bf_treasure_inventory(user_id, treasure_id, quantity)
  select player, id, 1 from public.bf_treasure_catalog
  where name like 'Favorite test treasure %';
  select array_agg(id order by name) into favorite_ids
  from (
    select id, name from public.bf_treasure_catalog
    where name like 'Favorite test treasure %'
    order by name
    limit 4
  ) favorites;
  favorite_ids := favorite_ids || common_id;
  perform set_config('request.jwt.claim.sub', player::text, true);
  state_value := public.bf_treasure_set_favorites(favorite_ids);
  assert jsonb_array_length(state_value->'favorite_ids') = 5;
  memory_value := public.bf_treasure_memory_access();
  assert jsonb_array_length(memory_value->'owned') = 6;
  assert jsonb_array_length(memory_value->'favorite_ids') = 5;
  assert exists (
    select 1 from jsonb_array_elements(memory_value->'owned') as entries(item)
    where item->>'id' = common_id::text
  );
  memory_value := public.bf_treasure_profile_memory_access(player);
  assert jsonb_array_length(memory_value->'favorite_ids') = 5;
  assert not (memory_value ? 'owned');
  perform set_config('request.jwt.claim.sub', other_player::text, true);
  memory_value := public.bf_treasure_memory_access();
  assert jsonb_array_length(memory_value->'owned') = 0;
  assert jsonb_array_length(memory_value->'favorite_ids') = 0;
  assert jsonb_array_length(public.bf_treasure_profile_memory_access(player)->'favorite_ids') = 5;
  perform set_config('request.jwt.claim.sub', player::text, true);
  assert jsonb_array_length(public.bf_treasure_profile_showcase(player)) = 5;
  caught := false;
  begin
    perform public.bf_treasure_set_favorites(favorite_ids || common_id);
  exception when raise_exception then
    caught := sqlerrm = 'Choose up to five favorite treasures';
  end;
  assert caught;
  assert jsonb_array_length(public.bf_treasure_profile_showcase(player)) = 5;

  -- Selling the last copy pays the catalog value once and removes it from the
  -- showcase; a lost response can be retried with the same request identifier.
  select balance into balance_before from public.bf_wallets where user_id = player;
  sale_value := public.bf_treasure_sell(common_id, 1, sale_request);
  assert (sale_value->>'coins_awarded')::bigint = 37;
  assert not (sale_value->>'already_applied')::boolean;
  select balance into balance_after from public.bf_wallets where user_id = player;
  assert balance_after = coalesce(balance_before, 0) + 37;
  assert not exists(select 1 from public.bf_treasure_inventory
    where user_id = player and treasure_id = common_id);
  assert not exists(select 1 from public.bf_treasure_favorites
    where user_id = player and treasure_id = common_id);
  retry_sale := public.bf_treasure_sell(common_id, 1, sale_request);
  assert (retry_sale->>'already_applied')::boolean;
  select balance into balance_after from public.bf_wallets where user_id = player;
  assert balance_after = coalesce(balance_before, 0) + 37;

  perform set_config('request.jwt.claim.sub', other_player::text, true);
  caught := false;
  begin
    perform public.bf_admin_treasure_list();
  exception when raise_exception then
    caught := sqlerrm = 'Administrator access required';
  end;
  assert caught;
  perform set_config('request.jwt.claim.sub', admin_user::text, true);
  assert jsonb_array_length(public.bf_admin_treasure_list()->'entries') = 7;
  snapshot_value := public.bf_catalog_memory_snapshot_extended()::jsonb;
  assert jsonb_array_length(snapshot_value->'special'->'cosmetics') > 0;
  assert jsonb_array_length(snapshot_value->'special'->'treasures') = 7;
  assert exists (
    select 1 from jsonb_array_elements(snapshot_value->'special'->'treasures') as entries(item)
    where item->>'id' = common_id::text and item->>'sell_value' = '37'
  );

  raise notice 'PASS: treasure rewards, personal access, shared snapshot refreshes, showcases, and exactly-once sales.';
end
$test$;

rollback;
