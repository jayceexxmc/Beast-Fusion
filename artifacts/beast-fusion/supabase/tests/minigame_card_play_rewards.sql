\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database() <> 'beast_fusion_test' then
    raise exception 'Disposable test DB required';
  end if;
end $$;

do $test$
declare
  u uuid := gen_random_uuid();
  room uuid;
  before_xp integer;
  before_coins bigint;
  state_payload jsonb;
begin
  insert into auth.users(id, email, raw_user_meta_data)
  values (u, 'youknow-card-rewards@game.test', '{"username":"CardPlayRanger"}');
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform public.bf_credit_coins(u, 'youknow-card-rewards-fixture', 'care', 1000, '{}');

  room := public.bf_mini_lobby('create', '{"game":"youknow","capacity":2}');
  perform public.bf_mini_lobby('ready', jsonb_build_object('room_id', room));
  perform public.bf_mini_lobby('fill_bots', jsonb_build_object('room_id', room));
  perform public.bf_mini_lobby('start', jsonb_build_object('room_id', room));
  update public.bf_mini_seats set coin_multiplier = 8 where room_id = room and seat = 0;

  select total_xp into before_xp from public.profiles where id = u;
  select balance into before_coins from public.bf_wallets where user_id = u;
  state_payload := jsonb_build_object(
    'game', 'youknow',
    'youknow_card_play_events', jsonb_build_array(
      jsonb_build_object('seat', 0, 'step', 1),
      jsonb_build_object('seat', 1, 'step', 1)
    )
  );

  update public.bf_mini_rooms set state = state_payload where id = room;
  assert (select total_xp = before_xp + 1 from public.profiles where id = u);
  assert (select balance = before_coins + 1 from public.bf_wallets where user_id = u);
  assert (select count(*) = 1 from public.bf_mini_card_play_rewards where room_id = room);
  assert (select count(*) = 1 and min(amount) = 1 and bool_and(details->>'fixed_coin_reward' = 'true')
    from public.bf_coin_events
    where user_id = u and event_key like 'mini-card-play:' || room::text || ':%');

  -- Reapplying the same state and event must not grant another reward.
  update public.bf_mini_rooms set state = state_payload where id = room;
  assert (select total_xp = before_xp + 1 from public.profiles where id = u);
  assert (select balance = before_coins + 1 from public.bf_wallets where user_id = u);

  -- The play history can contain several new actions when an offline game syncs.
  state_payload := jsonb_set(
    state_payload,
    '{youknow_card_play_events}',
    state_payload->'youknow_card_play_events' || jsonb_build_array(jsonb_build_object('seat', 0, 'step', 2))
  );
  update public.bf_mini_rooms set state = state_payload where id = room;
  assert (select total_xp = before_xp + 2 from public.profiles where id = u);
  assert (select balance = before_coins + 2 from public.bf_wallets where user_id = u);
  assert (select count(*) = 2 from public.bf_mini_card_play_rewards where room_id = room);
  raise notice 'PASS: each human YouKnow card play grants exactly one fixed coin and account XP, independent of stake multiplier, with retry and offline-batch idempotency.';
end
$test$;
rollback;
