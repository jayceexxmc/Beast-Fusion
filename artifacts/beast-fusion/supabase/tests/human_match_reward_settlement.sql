\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database() <> 'beast_fusion_test' then
    raise exception 'Disposable test database required';
  end if;
end $$;

do $test$
declare
  arena_host uuid := gen_random_uuid();
  arena_guest uuid := gen_random_uuid();
  takeover_host uuid := gen_random_uuid();
  takeover_guest uuid := gen_random_uuid();
  bot_only_host uuid := gen_random_uuid();
  forfeited_host uuid := gen_random_uuid();
  forfeited_guest uuid := gen_random_uuid();
  complex_host uuid := gen_random_uuid();
  complex_guest uuid := gen_random_uuid();
  complex_bot_host uuid := gen_random_uuid();
  test_user uuid;
  roster_user uuid;
  v_room uuid;
  v_match uuid;
  v_host_deck uuid;
  v_guest_deck uuid;
  v_card uuid;
  v_card_ids uuid[];
  v_deck jsonb;
  v_state jsonb;
  v_loaded jsonb;
  v_before_xp bigint;
  v_balance bigint;
  v_weekday_win integer;
  v_weekday_loss integer;
  v_base bigint;
  i integer;
begin
  insert into auth.users(id, email, raw_user_meta_data)
  values
    (arena_host, 'arena-host-' || arena_host || '@game.test', '{"username":"ArenaHostQA"}'),
    (arena_guest, 'arena-guest-' || arena_guest || '@game.test', '{"username":"ArenaGuestQA"}'),
    (takeover_host, 'takeover-host-' || takeover_host || '@game.test', '{"username":"TakeoverHostQA"}'),
    (takeover_guest, 'takeover-guest-' || takeover_guest || '@game.test', '{"username":"TakeoverGuestQA"}'),
    (bot_only_host, 'bot-host-' || bot_only_host || '@game.test', '{"username":"BotHostQA"}'),
    (forfeited_host, 'forfeit-host-' || forfeited_host || '@game.test', '{"username":"ForfeitHostQA"}'),
    (forfeited_guest, 'forfeit-guest-' || forfeited_guest || '@game.test', '{"username":"ForfeitGuestQA"}'),
    (complex_host, 'complex-host-' || complex_host || '@game.test', '{"username":"ComplexHostQA"}'),
    (complex_guest, 'complex-guest-' || complex_guest || '@game.test', '{"username":"ComplexGuestQA"}'),
    (complex_bot_host, 'complex-bot-host-' || complex_bot_host || '@game.test', '{"username":"ComplexBotHostQA"}');

  foreach test_user in array array[
    arena_host, arena_guest, takeover_host, takeover_guest, bot_only_host,
    forfeited_host, forfeited_guest, complex_host, complex_guest, complex_bot_host
  ] loop
    perform set_config('request.jwt.claim.sub', test_user::text, true);
    perform public.initialize_profile();
  end loop;

  create or replace function public.bf_is_double_reward_weekend(
    p_at timestamptz default clock_timestamp()
  )
  returns boolean
  language sql
  stable
  set search_path = pg_catalog, pg_temp
  as $weekend$
    select coalesce(current_setting('bf.test_weekend', true), 'false') = 'true'
  $weekend$;

  select win, loss into v_weekday_win, v_weekday_loss
  from public.bf_economy_rules;
  select jsonb_agg(jsonb_build_object('slot', n))
  into v_deck
  from generate_series(1, 12) n;

  -- Two original human seats double positive XP and coins on weekdays.
  perform set_config('bf.test_weekend', 'false', true);
  v_room := gen_random_uuid();
  insert into public.bf_rooms(
    id, kind, mode, host_id, difficulty, status, auto_fill, wait_seconds,
    turn_seconds, grace_seconds, schedule, fill_at
  )
  values (
    v_room, 'private', '1v1', arena_host, 'normal', 'active', false,
    30, 60, 30, '[]'::jsonb, clock_timestamp()
  );
  insert into public.bf_seats(
    room_id, seat, user_id, username, is_bot, team, deck
  )
  values
    (v_room, 0, arena_host, 'Arena host', false, 0, v_deck),
    (v_room, 1, arena_guest, 'Arena guest', false, 1, v_deck);
  v_match := gen_random_uuid();
  insert into public.bf_matches(id, room_id, turn, state, deadline, scores, completed_at)
  values (v_match, v_room, 6, 'completed', clock_timestamp(), array[10, 5], clock_timestamp());
  select total_xp into v_before_xp from public.profiles where id = arena_host;
  perform public.bf_reward(v_match);
  assert (select xp = 200 and human_match_multiplier = 2 and weekend_multiplier = 1
    from public.bf_rewards where match_id = v_match and user_id = arena_host),
    'Human Arena winner receipt must store the doubled weekday XP and multiplier';
  assert (select xp = 80 and human_match_multiplier = 2
    from public.bf_rewards where match_id = v_match and user_id = arena_guest),
    'A human Arena loss still earns doubled positive XP';
  assert (select total_xp = v_before_xp + 200 from public.profiles where id = arena_host),
    'Profile XP must equal the stored human-match receipt';
  assert (select amount = (v_weekday_win + 5) * 2
    from public.bf_coin_events where user_id = arena_host and event_key = 'online:' || v_match::text),
    'Human Arena coins must be doubled exactly once on weekdays';
  assert (select details->>'human_match_multiplier' = '2'
      and details->>'weekend_reward_multiplier' is null
    from public.bf_coin_events where user_id = arena_host and event_key = 'online:' || v_match::text),
    'Coin receipts must identify the human multiplier without inventing a weekend multiplier';
  perform set_config('request.jwt.claim.sub', arena_host::text, true);
  v_loaded := public.bf_online_state(v_room);
  assert v_loaded#>>'{reward,xp}' = '200'
      and v_loaded#>>'{reward,human_match_multiplier}' = '2'
      and v_loaded#>>'{reward,weekend_multiplier}' = '1',
    'The Arena match state must expose the actual XP receipt and multipliers';

  -- Bot takeover does not remove the second human from the original roster.
  perform set_config('bf.test_weekend', 'true', true);
  v_room := gen_random_uuid();
  insert into public.bf_rooms(
    id, kind, mode, host_id, difficulty, status, auto_fill, wait_seconds,
    turn_seconds, grace_seconds, schedule, fill_at
  )
  values (
    v_room, 'private', '1v1', takeover_host, 'normal', 'active', false,
    30, 60, 30, '[]'::jsonb, clock_timestamp()
  );
  insert into public.bf_seats(
    room_id, seat, user_id, username, is_bot, bot_controlled, team, deck
  )
  values
    (v_room, 0, takeover_host, 'Takeover host', false, false, 0, v_deck),
    (v_room, 1, takeover_guest, 'Takeover guest', false, true, 1, v_deck);
  v_match := gen_random_uuid();
  insert into public.bf_matches(id, room_id, turn, state, deadline, scores, completed_at)
  values (v_match, v_room, 6, 'completed', clock_timestamp(), array[35, 10], clock_timestamp());
  select total_xp into v_before_xp from public.profiles where id = takeover_host;
  perform public.bf_reward(v_match);
  assert (select xp = 800 and human_match_multiplier = 2 and weekend_multiplier = 2
    from public.bf_rewards where match_id = v_match and user_id = takeover_host),
    'Human XP, the existing score bonus, and Double Weekend must stack to fourfold';
  assert (select xp = 160 and human_match_multiplier = 2 and weekend_multiplier = 2
    from public.bf_rewards where match_id = v_match and user_id = takeover_guest),
    'Bot-controlled original humans remain eligible for their human-match reward';
  assert (select total_xp = v_before_xp + 800 from public.profiles where id = takeover_host),
    'Weekend XP must be credited once, not doubled again by the profile trigger';
  assert (select amount = (details->>'base_match_coin_reward')::bigint * 4
      and details->>'human_match_multiplier' = '2'
      and details->>'weekend_reward_multiplier' = '2'
    from public.bf_coin_events where user_id = takeover_host and event_key = 'online:' || v_match::text),
    'Human Arena coin receipt must show the actual fourfold payout';
  select balance into v_balance from public.bf_wallets where user_id = takeover_host;
  perform public.bf_reward(v_match);
  assert (select total_xp = v_before_xp + 800 from public.profiles where id = takeover_host),
    'Repeated Arena settlement must not grant XP again';
  assert (select balance = v_balance from public.bf_wallets where user_id = takeover_host),
    'Repeated Arena settlement must not grant coins again';

  -- One human plus a bot keeps the bot-only base multiplier, even on weekends.
  v_room := gen_random_uuid();
  insert into public.bf_rooms(
    id, kind, mode, host_id, difficulty, status, auto_fill, wait_seconds,
    turn_seconds, grace_seconds, schedule, fill_at
  )
  values (
    v_room, 'private', '1v1', bot_only_host, 'normal', 'active', false,
    30, 60, 30, '[]'::jsonb, clock_timestamp()
  );
  insert into public.bf_seats(
    room_id, seat, user_id, username, is_bot, team, deck
  )
  values
    (v_room, 0, bot_only_host, 'Bot-match host', false, 0, v_deck),
    (v_room, 1, null, 'Test Bot', true, 1, v_deck);
  v_match := gen_random_uuid();
  insert into public.bf_matches(id, room_id, turn, state, deadline, scores, completed_at)
  values (v_match, v_room, 6, 'completed', clock_timestamp(), array[10, 5], clock_timestamp());
  perform public.bf_reward(v_match);
  assert (select xp = 200 and human_match_multiplier = 1 and weekend_multiplier = 2
    from public.bf_rewards where match_id = v_match and user_id = bot_only_host),
    'Bot-only Arena matches retain the existing weekend bonus but no human multiplier';
  assert (select amount = (details->>'base_match_coin_reward')::bigint * 2
      and details->>'human_match_multiplier' = '1'
      and details->>'weekend_reward_multiplier' = '2'
    from public.bf_coin_events where user_id = bot_only_host and event_key = 'online:' || v_match::text),
    'Bot-only Arena coin rewards must not gain the human multiplier';

  -- A voluntary forfeit stays in the original roster but gets no reward.
  perform set_config('bf.test_weekend', 'false', true);
  v_room := gen_random_uuid();
  insert into public.bf_rooms(
    id, kind, mode, host_id, difficulty, status, auto_fill, wait_seconds,
    turn_seconds, grace_seconds, schedule, fill_at
  )
  values (
    v_room, 'private', '1v1', forfeited_host, 'normal', 'active', false,
    30, 60, 30, '[]'::jsonb, clock_timestamp()
  );
  insert into public.bf_seats(
    room_id, seat, user_id, username, is_bot, team, deck, forfeited_at
  )
  values
    (v_room, 0, forfeited_host, 'Forfeit host', false, 0, v_deck, null),
    (v_room, 1, forfeited_guest, 'Forfeit guest', false, 1, v_deck, clock_timestamp());
  v_match := gen_random_uuid();
  insert into public.bf_matches(id, room_id, turn, state, deadline, scores, completed_at)
  values (v_match, v_room, 6, 'completed', clock_timestamp(), array[10, 5], clock_timestamp());
  perform public.bf_reward(v_match);
  assert (select xp = 200 and human_match_multiplier = 2
    from public.bf_rewards where match_id = v_match and user_id = forfeited_host),
    'The remaining player qualifies from the original human roster';
  assert not exists (
    select 1 from public.bf_rewards where match_id = v_match and user_id = forfeited_guest
  ), 'A forfeited human must not receive a reward';
  assert public.bf_human_match_positive_reward(
    forfeited_host, array[forfeited_host, forfeited_guest], -100
  ) = -100, 'The human multiplier must never change negative coin amounts';

  -- Give Complex Mode valid saved decks for two real players and a bot match.
  foreach roster_user in array array[complex_host, complex_guest, complex_bot_host] loop
    v_card_ids := array[]::uuid[];
    for i in 1..16 loop
      insert into public.cards(
        owner_id, name, element, power, category, rarity, copies,
        complex_ability_id, discovery_identity, image_path
      )
      values (
        roster_user, 'Human reward fixture ' || i, 'Water', 4, 'Animal',
        case when i > 14 then 'mythical' else 'common' end,
        2, 'herd', 'human-reward:' || gen_random_uuid()::text, 'fixture.png'
      )
      returning id into v_card;
      v_card_ids := array_append(v_card_ids, v_card);
    end loop;
    insert into public.bf_complex_decks(owner_id, name, card_ids)
    values (roster_user, 'Human reward fixture deck', v_card_ids)
    returning id into v_host_deck;
    if roster_user = complex_host then
      v_guest_deck := v_host_deck;
    elsif roster_user = complex_guest then
      -- Keep the guest's deck separately for the human match.
      v_guest_deck := v_host_deck;
    end if;
  end loop;
  select id into v_host_deck from public.bf_complex_decks
  where owner_id = complex_host order by created_at desc limit 1;
  select id into v_guest_deck from public.bf_complex_decks
  where owner_id = complex_guest order by created_at desc limit 1;
  v_state := jsonb_build_object(
    'phase', 'complete',
    'players', jsonb_build_array(
      jsonb_build_object('userId', complex_host::text),
      jsonb_build_object('userId', complex_guest::text)
    ),
    'lanes', jsonb_build_array(
      jsonb_build_object('id', 'left', 'factor', 'high_power'),
      jsonb_build_object('id', 'middle', 'factor', 'high_power'),
      jsonb_build_object('id', 'right', 'factor', 'high_power')
    ),
    'board', '[]'::jsonb,
    'result', jsonb_build_object(
      'winner', complex_host::text,
      'laneTotals', jsonb_build_object(
        complex_host::text, jsonb_build_object('left', 10, 'middle', 10, 'right', 10),
        complex_guest::text, jsonb_build_object('left', 5, 'middle', 5, 'right', 5)
      )
    )
  );

  perform set_config('bf.test_weekend', 'true', true);
  v_match := gen_random_uuid();
  insert into public.bf_complex_matches(
    id, room_code, host_user_id, guest_user_id, host_deck_id, guest_deck_id,
    status, state, winner_user_id, guest_is_bot
  )
  values (
    v_match, upper(substr(replace(v_match::text, '-', ''), 1, 6)),
    complex_host, complex_guest, v_host_deck, v_guest_deck,
    'complete', v_state, complex_host, false
  );
  perform public.bf_complex_settle_completed_match(v_match, complex_host);
  assert (select human_match_multiplier = 2 and weekend_multiplier = 2
      and base_streak_bonus = 5 and streak_bonus = 20 and lane_sweep_bonus = 1000
    from public.bf_complex_match_rewards where match_id = v_match and user_id = complex_host),
    'Complex human reward receipts must store actual fourfold streak and lane-sweep payouts';
  assert (select amount = 20 and details->>'human_match_multiplier' = '2'
      and details->>'weekend_reward_multiplier' = '2'
    from public.bf_coin_events where user_id = complex_host and event_key = 'complex-streak:' || v_match::text),
    'Complex streak coins must stack human and Double Weekend multipliers';
  assert (select amount = 1000 and details->>'base_lane_sweep_bonus' = '250'
    from public.bf_coin_events where user_id = complex_host and event_key = 'complex-lane-sweep:' || v_match::text),
    'Complex lane-sweep receipt must report its actual fourfold award and base';
  v_loaded := public.bf_complex_match_load(complex_host, v_match);
  assert v_loaded#>>'{reward,human_match_multiplier}' = '2'
      and v_loaded#>>'{reward,streak_bonus}' = '20'
      and v_loaded#>>'{reward,lane_sweep_bonus}' = '1000',
    'Complex match results must expose the actual reward and human multiplier';
  select balance into v_balance from public.bf_wallets where user_id = complex_host;
  perform public.bf_complex_settle_completed_match(v_match, complex_host);
  assert (select balance = v_balance from public.bf_wallets where user_id = complex_host),
    'A repeated Complex settlement must not pay twice';

  -- Bot Complex rewards retain their existing weekend and lane-sweep amounts.
  select id into v_host_deck from public.bf_complex_decks
  where owner_id = complex_bot_host order by created_at desc limit 1;
  v_state := jsonb_build_object(
    'phase', 'complete',
    'players', jsonb_build_array(
      jsonb_build_object('userId', complex_bot_host::text),
      jsonb_build_object('userId', 'complex-bot')
    ),
    'lanes', jsonb_build_array(
      jsonb_build_object('id', 'left', 'factor', 'high_power'),
      jsonb_build_object('id', 'middle', 'factor', 'high_power'),
      jsonb_build_object('id', 'right', 'factor', 'high_power')
    ),
    'board', '[]'::jsonb,
    'result', jsonb_build_object(
      'winner', complex_bot_host::text,
      'laneTotals', jsonb_build_object(
        complex_bot_host::text, jsonb_build_object('left', 10, 'middle', 10, 'right', 10),
        'complex-bot', jsonb_build_object('left', 5, 'middle', 5, 'right', 5)
      )
    )
  );
  v_match := gen_random_uuid();
  insert into public.bf_complex_matches(
    id, room_code, host_user_id, host_deck_id, status, state,
    winner_user_id, guest_is_bot
  )
  values (
    v_match, upper(substr(replace(v_match::text, '-', ''), 1, 6)),
    complex_bot_host, v_host_deck, 'complete', v_state, complex_bot_host, true
  );
  perform public.bf_complex_match_bot_settle(v_match, false);
  assert (select human_match_multiplier = 1 and lane_sweep_bonus = 250
    from public.bf_complex_match_rewards where match_id = v_match and user_id = complex_bot_host),
    'Complex bot matches must not receive the human bonus';
  assert (select amount = 250 from public.bf_coin_events
    where user_id = complex_bot_host and event_key = 'complex-lane-sweep:' || v_match::text),
    'Complex bot lane-sweep reward remains unchanged on Double Weekend';

  raise notice 'PASS: Arena and Complex human payouts, Double Weekend stacking, bot-only and bot takeover eligibility, forfeits, receipts, and exactly-once settlement.';
end
$test$;
rollback;
