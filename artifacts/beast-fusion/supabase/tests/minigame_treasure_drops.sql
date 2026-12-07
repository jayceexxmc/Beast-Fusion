\set ON_ERROR_STOP on
begin;

do $test$
declare
  user_one uuid := gen_random_uuid();
  user_two uuid := gen_random_uuid();
  user_three uuid := gen_random_uuid();
  room_id uuid;
  source_one uuid := gen_random_uuid();
  source_two uuid := gen_random_uuid();
  source_three uuid := gen_random_uuid();
  common_id uuid := gen_random_uuid();
  unique_one uuid := gen_random_uuid();
  unique_two uuid := gen_random_uuid();
  unique_three uuid := gen_random_uuid();
  reward jsonb;
  rogue_reward jsonb;
  first_unique_id uuid;
  second_unique_id uuid;
  test_definition text;
begin
  insert into auth.users(id, email, raw_user_meta_data)
  values
    (user_one, user_one::text || '@minigame-treasure.test', '{"username":"TreasureOne"}'),
    (user_two, user_two::text || '@minigame-treasure.test', '{"username":"TreasureTwo"}'),
    (user_three, user_three::text || '@minigame-treasure.test', '{"username":"TreasureThree"}');
  perform set_config('request.jwt.claim.sub', user_one::text, true);
  perform public.initialize_profile();
  perform set_config('request.jwt.claim.sub', user_two::text, true);
  perform public.initialize_profile();
  perform set_config('request.jwt.claim.sub', user_three::text, true);
  perform public.initialize_profile();

  insert into public.bf_treasure_catalog(id, name, rarity, image_path, sell_value, active)
  values
    (common_id, 'Minigame Common Fixture', 'common', 'admin/fixture/minigame-common.png', 50, true),
    (unique_one, 'Minigame 1/1 Fixture One', 'one_of_one', 'admin/fixture/minigame-unique-one.png', 100, true),
    (unique_two, 'Minigame 1/1 Fixture Two', 'one_of_one', 'admin/fixture/minigame-unique-two.png', 100, true),
    (unique_three, 'Minigame 1/1 Fixture Three', 'one_of_one', 'admin/fixture/minigame-unique-three.png', 100, true);

  select pg_get_functiondef('public.bf_record_minigame_treasure_drop(uuid,text,uuid)'::regprocedure)
    into test_definition;
  assert strpos(test_definition, 'random() * 100') > 0
    and strpos(test_definition, 'random() * 1000') > 0,
    'Each eligible completion must independently roll 5 percent and 1 in 1,000 chances';

  assert (select count(*) = 10 from pg_trigger where not tgisinternal and tgname in (
    'bf_mini_room_treasure_completion',
    'bf_chess_treasure_completion',
    'bf_checkers_treasure_completion',
    'bf_beastdoku_treasure_completion',
    'bf_peggle_treasure_completion',
    'bf_trophy_wars_treasure_completion',
    'bf_word_rush_treasure_completion',
    'bf_animal_quiz_treasure_completion',
    'bf_bible_trivia_treasure_completion',
    'bf_gladiator_treasure_completion'
  )), 'Every reward-eligible minigame completion must be connected to the roll';

  insert into public.bf_mini_rooms(game, code, invite_token, host_id, capacity, status)
  values (
    'connect_four',
    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)),
    replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
    user_one, 4, 'active'
  ) returning id into room_id;
  insert into public.bf_mini_seats(room_id, seat, user_id, username, is_bot, forfeited)
  values
    (room_id, 0, user_one, 'TreasureOne', false, false),
    (room_id, 1, user_two, 'TreasureTwo', false, true),
    (room_id, 2, null, 'Minigame Bot', true, false),
    (room_id, 3, user_three, 'TreasureThree', false, false);
  update public.bf_mini_rooms
  set status = 'completed',
      state = jsonb_build_object('results', jsonb_build_array(
        jsonb_build_object('seat', 0, 'outcome', 'win'),
        jsonb_build_object('seat', 1, 'outcome', 'loss'),
        jsonb_build_object('seat', 2, 'outcome', 'loss'),
        jsonb_build_object('seat', 3, 'outcome', 'draw')
      ))
  where id = room_id;
  assert (select count(*) = 2 from public.bf_minigame_treasure_drops
    where game = 'mini_room' and source_id = room_id),
    'A completed room must roll once for each participating human, excluding forfeits and bots';
  assert (select count(*) = 0 from public.bf_minigame_treasure_drops
    where game = 'mini_room' and source_id = room_id and user_id = user_two),
    'A forfeited seat must not receive a completion roll';

  insert into public.bf_minigame_treasure_drops(
    user_id, game, source_id, treasure_roll, treasure_status, one_of_one_roll, one_of_one_status
  ) values (user_one, 'beast_peggle', source_one, 0, 'pending', 0, 'pending');
  perform set_config('request.jwt.claim.sub', user_one::text, true);
  reward := public.bf_minigame_treasure_bonus('beast_peggle', source_one);
  assert reward#>>'{drops,0,treasure,id}' = common_id::text,
    'The 5 percent treasure should use the Wild Pack rarity weights';
  assert (reward#>>'{drops,0,one_of_one_treasure,is_one_of_one}')::boolean,
    'A 1-in-1,000 roll should award a unique treasure independently';
  first_unique_id := (reward#>>'{drops,0,one_of_one_treasure,id}')::uuid;
  rogue_reward := public.bf_roguelite_grant_treasure(
    user_one, jsonb_build_object('id', unique_one, 'rarity', 'one_of_one')
  );
  assert (rogue_reward->>'id')::uuid <> first_unique_id
    and (rogue_reward->>'is_one_of_one')::boolean,
    'Rogue Run must use the same globally unique 1/1 award ledger without repeating an already-claimed item';
  assert (select count(*) = 2 from public.bf_treasure_one_of_one_claims
    where treasure_id in (unique_one, unique_two, unique_three)),
    'The Rogue Run and minigame rewards must permanently claim distinct unique items';

  -- A second account can claim another 1/1, but never an already-claimed item.
  insert into public.bf_minigame_treasure_drops(
    user_id, game, source_id, treasure_roll, treasure_status, one_of_one_roll, one_of_one_status
  ) values (user_two, 'chess', source_two, 5, 'miss', 0, 'pending');
  perform set_config('request.jwt.claim.sub', user_two::text, true);
  reward := public.bf_minigame_treasure_bonus('chess', source_two);
  second_unique_id := (reward#>>'{drops,0,one_of_one_treasure,id}')::uuid;
  assert second_unique_id is not null and second_unique_id <> first_unique_id
    and second_unique_id <> (rogue_reward->>'id')::uuid,
    'A different account must receive a distinct unclaimed 1/1 treasure';

  insert into public.bf_minigame_treasure_drops(
    user_id, game, source_id, treasure_roll, treasure_status, one_of_one_roll, one_of_one_status
  ) values (user_three, 'checkers', source_three, 5, 'miss', 0, 'pending');
  perform set_config('request.jwt.claim.sub', user_three::text, true);
  reward := public.bf_minigame_treasure_bonus('checkers', source_three);
  assert reward#>>'{drops,0,one_of_one_treasure}' is null
    and reward#>>'{drops,0,one_of_one_status}' = 'pending',
    'When every unique item is claimed, the 1/1 reward must remain pending instead of duplicating';

  perform set_config('request.jwt.claim.sub', user_one::text, true);
  reward := public.bf_minigame_treasure_bonus('beast_peggle', source_one);
  assert (reward#>>'{drops,0,newly_awarded}')::boolean is false
    and (reward#>>'{drops,0,newly_awarded_one_of_one}')::boolean is false,
    'Replaying a completion reward must not award either treasure twice';
  assert (select quantity = 1 from public.bf_treasure_inventory
    where user_id = user_one and treasure_id = common_id),
    'A replay must not duplicate the ordinary treasure inventory quantity';

  assert has_function_privilege('authenticated', 'public.bf_minigame_treasure_bonus(text,uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.bf_minigame_treasure_bonus(text,uuid)', 'EXECUTE'),
    'Only authenticated players may collect their minigame treasure receipts';
  raise notice 'PASS: all minigames receive saved 5 percent Wild-weight treasure rolls and independently roll globally unique 1/1 items at 1 in 1,000 completions.';
end
$test$;

rollback;
