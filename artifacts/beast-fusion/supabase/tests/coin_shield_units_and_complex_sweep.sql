begin;

do $test$
declare
  blackjack_user uuid := gen_random_uuid();
  youknow_user uuid := gen_random_uuid();
  complex_host uuid := gen_random_uuid();
  complex_guest uuid := gen_random_uuid();
  bot_host uuid := gen_random_uuid();
  v_room_id uuid;
  v_match_id uuid;
  host_deck uuid;
  guest_deck uuid;
  bot_deck uuid;
  state_value jsonb;
  result_value jsonb;
  loaded_match jsonb;
  version_value integer;
  balance_value bigint;
  card_ids uuid[];
  inserted_card_id uuid;
  rarity_value text;
  i integer;
begin
  assert current_database() = 'beast_fusion_test', 'Use the disposable test database';
  assert public.bf_coin_shield_protection_for_loss(2500, 2) = 2000;
  assert public.bf_coin_shield_protection_for_loss(500, 2) = 500;
  assert public.bf_coin_shield_protection_for_loss(-5, 2) = 0;
  assert public.bf_coin_shield_protection_for_loss(2500, 0) = 0;

  insert into auth.users(id, email, raw_user_meta_data) values
    (blackjack_user, blackjack_user::text || '@shield-units.test', '{"username":"ShieldBlackjackQA"}'),
    (youknow_user, youknow_user::text || '@shield-units.test', '{"username":"ShieldYouKnowQA"}'),
    (complex_host, complex_host::text || '@shield-units.test', '{"username":"SweepHostQA"}'),
    (complex_guest, complex_guest::text || '@shield-units.test', '{"username":"SweepGuestQA"}'),
    (bot_host, bot_host::text || '@shield-units.test', '{"username":"SweepBotHostQA"}');

  perform set_config('bf.golden_roll_suppressed', 'on', true);
  perform set_config('request.jwt.claim.sub', blackjack_user::text, true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id, balance) values (blackjack_user, 10000)
  on conflict (user_id) do update set balance = excluded.balance;
  perform public.bf_coin_shield_record(blackjack_user, 'shield-units-bj:' || blackjack_user::text, 'paid_store', 10, '{}');

  v_room_id := public.bf_mini_lobby('create', '{"game":"blackjack","capacity":1,"mode":"solo"}');
  perform public.bf_mini_lobby('ready', jsonb_build_object(
    'room_id', v_room_id, 'bet', 2500, 'coin_shields_selected', 2, 'use_coin_shield', true
  ));
  assert (select s.coin_shields_selected = 2 and s.coin_shield_opt_in
    from public.bf_mini_seats s where s.room_id = v_room_id and s.user_id = blackjack_user),
    'Ready stores the requested count without spending shields';
  assert (select balance = 10 from public.bf_coin_shields where user_id = blackjack_user);
  perform public.bf_mini_lobby('start', jsonb_build_object('room_id', v_room_id));
  assert (select s.coin_shields_used = 2 from public.bf_mini_seats s where s.room_id = v_room_id and s.user_id = blackjack_user);
  assert (select balance = 8 from public.bf_coin_shields where user_id = blackjack_user);
  assert (select balance = 7500 from public.bf_wallets where user_id = blackjack_user),
    'Blackjack wager remains charged at start';

  select version into version_value from public.bf_mini_rooms where id = v_room_id;
  state_value := jsonb_build_object(
    'game', 'blackjack', 'status', 'completed',
    'results', jsonb_build_array(jsonb_build_object('seat', 0, 'outcome', 'loss', 'bet', 2500, 'coins', 0))
  );
  assert public.bf_mini_commit(v_room_id, version_value, state_value, null, null);
  select x into result_value
  from public.bf_mini_rooms r, jsonb_array_elements(r.state->'results') x
  where r.id = v_room_id and (x->>'seat')::integer = 0;
  assert (result_value->>'coin_shields_used')::integer = 2;
  assert (result_value->>'coins_protected')::integer = 2000;
  assert (result_value->>'coins')::integer = 2000;
  assert (select balance = 9500 from public.bf_wallets where user_id = blackjack_user);
  assert (select amount = 2000 from public.bf_coin_events
    where user_id = blackjack_user and event_key = 'mini-shield:' || v_room_id::text);
  assert not public.bf_mini_commit(v_room_id, version_value, state_value, null, null),
    'A retried settlement does not credit a second refund';

  perform set_config('request.jwt.claim.sub', youknow_user::text, true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id, balance) values (youknow_user, 10000)
  on conflict (user_id) do update set balance = excluded.balance;
  perform public.bf_coin_shield_record(youknow_user, 'shield-units-yk:' || youknow_user::text, 'paid_store', 10, '{}');
  v_room_id := public.bf_mini_lobby('create', jsonb_build_object(
    'game', 'youknow', 'capacity', 4, 'mode', 'solo', 'coin_multiplier', 30
  ));
  perform public.bf_mini_lobby('fill_bots', jsonb_build_object('room_id', v_room_id));
  perform public.bf_mini_lobby('ready', jsonb_build_object(
    'room_id', v_room_id, 'coin_shields_selected', 2, 'use_coin_shield', true
  ));
  assert (select s.coin_shields_selected = 2 from public.bf_mini_seats s
    where s.room_id = v_room_id and s.user_id = youknow_user),
    'The selected amount can be less than the legacy 30x default';
  perform public.bf_mini_lobby('start', jsonb_build_object('room_id', v_room_id));
  assert (select s.coin_shields_used = 2 from public.bf_mini_seats s
    where s.room_id = v_room_id and s.user_id = youknow_user);
  assert (select balance = 8 from public.bf_coin_shields where user_id = youknow_user);
  select version into version_value from public.bf_mini_rooms where id = v_room_id;
  state_value := jsonb_build_object(
    'game', 'youknow', 'status', 'completed',
    'players', jsonb_build_array(
      jsonb_build_object('seat', 0, 'hand', jsonb_build_array(
        jsonb_build_object('value', 'draw4'), jsonb_build_object('value', '2')
      )),
      jsonb_build_object('seat', 1, 'hand', '[]'::jsonb),
      jsonb_build_object('seat', 2, 'hand', jsonb_build_array(jsonb_build_object('value', '9'))),
      jsonb_build_object('seat', 3, 'hand', jsonb_build_array(
        jsonb_build_object('value', 'skip'), jsonb_build_object('value', '5')
      ))
    ),
    'results', jsonb_build_array(
      jsonb_build_object('seat', 0, 'outcome', 'loss', 'coins', 0),
      jsonb_build_object('seat', 1, 'outcome', 'win', 'coins', 0),
      jsonb_build_object('seat', 2, 'outcome', 'win', 'coins', 0),
      jsonb_build_object('seat', 3, 'outcome', 'loss', 'coins', 0)
    )
  );
  assert public.bf_mini_commit(v_room_id, version_value, state_value, null, null);
  select x into result_value
  from public.bf_mini_rooms r, jsonb_array_elements(r.state->'results') x
  where r.id = v_room_id and (x->>'seat')::integer = 0;
  assert (result_value->>'coins_protected')::integer = 2000;
  assert (result_value->>'coin_shields_used')::integer = 2;
  assert (result_value->>'coins')::integer = -520;
  assert (select balance = 9480 from public.bf_wallets where user_id = youknow_user),
    'The remaining YouKnow loss is charged after partial protection';

  perform set_config('request.jwt.claim.sub', complex_host::text, true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id, balance) values (complex_host, 0)
  on conflict (user_id) do nothing;
  perform set_config('request.jwt.claim.sub', complex_guest::text, true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id, balance) values (complex_guest, 0)
  on conflict (user_id) do nothing;
  card_ids := '{}'::uuid[];
  for i in 1..16 loop
    rarity_value := case
      when i <= 3 then 'common'
      when i <= 6 then 'uncommon'
      when i <= 9 then 'rare'
      when i <= 12 then 'epic'
      when i <= 14 then 'legendary'
      else 'mythical'
    end;
    insert into public.cards(owner_id, name, element, power, category, rarity, copies, complex_ability_id, discovery_identity, image_path)
    values(complex_host, 'Sweep host card ' || i, 'Water', 4, 'Animal', rarity_value, 2,
      'herd', 'coin-shield-sweep:' || gen_random_uuid()::text, 'fixture.png')
    returning id into inserted_card_id;
    card_ids := array_append(card_ids, inserted_card_id);
  end loop;
  insert into public.bf_complex_decks(owner_id, name, card_ids)
    values (complex_host, 'Sweep host fixture', card_ids) returning id into host_deck;
  card_ids := '{}'::uuid[];
  for i in 1..16 loop
    rarity_value := case
      when i <= 3 then 'common'
      when i <= 6 then 'uncommon'
      when i <= 9 then 'rare'
      when i <= 12 then 'epic'
      when i <= 14 then 'legendary'
      else 'mythical'
    end;
    insert into public.cards(owner_id, name, element, power, category, rarity, copies, complex_ability_id, discovery_identity, image_path)
    values(complex_guest, 'Sweep guest card ' || i, 'Water', 4, 'Animal', rarity_value, 2,
      'herd', 'coin-shield-sweep:' || gen_random_uuid()::text, 'fixture.png')
    returning id into inserted_card_id;
    card_ids := array_append(card_ids, inserted_card_id);
  end loop;
  insert into public.bf_complex_decks(owner_id, name, card_ids)
    values (complex_guest, 'Sweep guest fixture', card_ids) returning id into guest_deck;
  v_match_id := gen_random_uuid();
  state_value := jsonb_build_object(
    'phase', 'complete',
    'players', jsonb_build_array(
      jsonb_build_object('userId', complex_host::text),
      jsonb_build_object('userId', complex_guest::text)
    ),
    'lanes', jsonb_build_array(
      jsonb_build_object('id', 'left', 'factor', 'high_power'),
      jsonb_build_object('id', 'middle', 'factor', 'lowest_wins'),
      jsonb_build_object('id', 'right', 'factor', 'stampede')
    ),
    'board', jsonb_build_array(
      jsonb_build_object('ownerId', complex_host::text, 'lane', 'right', 'destroyed', false, 'staged', false),
      jsonb_build_object('ownerId', complex_host::text, 'lane', 'right', 'destroyed', false, 'staged', false),
      jsonb_build_object('ownerId', complex_guest::text, 'lane', 'right', 'destroyed', false, 'staged', false)
    ),
    'result', jsonb_build_object(
      'winner', complex_host::text,
      'laneTotals', jsonb_build_object(
        complex_host::text, jsonb_build_object('left', 10, 'middle', 5, 'right', 1),
        complex_guest::text, jsonb_build_object('left', 5, 'middle', 8, 'right', 100)
      )
    )
  );
  assert public.bf_complex_three_lane_sweep(state_value, complex_host, complex_guest::text),
    'The helper honors normal, lowest-wins, and Stampede lane scoring';
  assert not public.bf_complex_three_lane_sweep(
    jsonb_set(state_value, array['result','laneTotals',complex_host::text,'middle'], '9'::jsonb),
    complex_host, complex_guest::text
  ), 'A lane lost under Lowest Wins prevents the sweep';

  insert into public.bf_complex_matches(
    id, room_code, host_user_id, guest_user_id, host_deck_id, guest_deck_id,
    status, state, winner_user_id
  ) values (
    v_match_id, upper(substr(replace(v_match_id::text, '-', ''), 1, 6)),
    complex_host, complex_guest, host_deck, guest_deck,
    'complete', state_value, complex_host
  );
  perform public.bf_complex_settle_completed_match(v_match_id, complex_host);
  assert (select reward.lane_sweep_bonus = 250 from public.bf_complex_match_rewards reward
    where reward.match_id = v_match_id and reward.user_id = complex_host);
  assert (select amount = 250 from public.bf_coin_events
    where user_id = complex_host and event_key = 'complex-lane-sweep:' || v_match_id::text);
  loaded_match := public.bf_complex_match_load(complex_host, v_match_id);
  assert loaded_match#>>'{reward,lane_sweep_bonus}' = '250';
  select balance into balance_value from public.bf_wallets where user_id = complex_host;
  perform public.bf_complex_settle_completed_match(v_match_id, complex_host);
  assert (select balance = balance_value from public.bf_wallets where user_id = complex_host);
  assert (select count(*) = 1 from public.bf_coin_events
    where user_id = complex_host and event_key = 'complex-lane-sweep:' || v_match_id::text);

  perform set_config('request.jwt.claim.sub', bot_host::text, true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id, balance) values (bot_host, 0)
  on conflict (user_id) do nothing;
  card_ids := '{}'::uuid[];
  for i in 1..16 loop
    rarity_value := case
      when i <= 3 then 'common'
      when i <= 6 then 'uncommon'
      when i <= 9 then 'rare'
      when i <= 12 then 'epic'
      when i <= 14 then 'legendary'
      else 'mythical'
    end;
    insert into public.cards(owner_id, name, element, power, category, rarity, copies, complex_ability_id, discovery_identity, image_path)
    values(bot_host, 'Sweep bot host card ' || i, 'Water', 4, 'Animal', rarity_value, 2,
      'herd', 'coin-shield-sweep:' || gen_random_uuid()::text, 'fixture.png')
    returning id into inserted_card_id;
    card_ids := array_append(card_ids, inserted_card_id);
  end loop;
  insert into public.bf_complex_decks(owner_id, name, card_ids)
    values (bot_host, 'Bot sweep host fixture', card_ids) returning id into bot_deck;
  v_match_id := gen_random_uuid();
  state_value := jsonb_build_object(
    'phase', 'complete',
    'players', jsonb_build_array(
      jsonb_build_object('userId', bot_host::text),
      jsonb_build_object('userId', 'complex-bot')
    ),
    'lanes', jsonb_build_array(
      jsonb_build_object('id', 'left', 'factor', 'high_power'),
      jsonb_build_object('id', 'middle', 'factor', 'high_power'),
      jsonb_build_object('id', 'right', 'factor', 'high_power')
    ),
    'board', '[]'::jsonb,
    'result', jsonb_build_object(
      'winner', bot_host::text,
      'laneTotals', jsonb_build_object(
        bot_host::text, jsonb_build_object('left', 10, 'middle', 10, 'right', 10),
        'complex-bot', jsonb_build_object('left', 5, 'middle', 5, 'right', 5)
      )
    )
  );
  insert into public.bf_complex_matches(
    id, room_code, host_user_id, host_deck_id, status, state, winner_user_id, guest_is_bot
  ) values (
    v_match_id, upper(substr(replace(v_match_id::text, '-', ''), 1, 6)),
    bot_host, bot_deck, 'complete', state_value, bot_host, true
  );
  perform public.bf_complex_match_bot_settle(v_match_id, false);
  assert (select reward.lane_sweep_bonus = 250 from public.bf_complex_match_rewards reward
    where reward.match_id = v_match_id and reward.user_id = bot_host),
    'A human who sweeps all lanes against a bot earns the same bonus';
  assert (select amount = 250 from public.bf_coin_events
    where user_id = bot_host and event_key = 'complex-lane-sweep:' || v_match_id::text);

  raise notice 'PASS: exact selected shield counts are charged once; Blackjack and YouKnow losses are protected by 1,000-coin units; Complex three-lane sweeps award one retry-safe 250-coin bonus against human and bot opponents.';
end
$test$;

rollback;
