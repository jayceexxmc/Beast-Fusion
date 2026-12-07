begin;
do $test$
declare
  uid uuid := 'af401001-1000-4000-8000-000000000031';
  start_request uuid := 'af401001-1000-4000-8000-000000000032';
  refresh_request uuid := 'af401001-1000-4000-8000-000000000033';
  replay_request uuid := 'af401001-1000-4000-8000-000000000034';
  second_start_request uuid := 'af401001-1000-4000-8000-000000000035';
  second_advance_request uuid := 'af401001-1000-4000-8000-000000000036';
  empty_start_request uuid := 'af401001-1000-4000-8000-000000000037';
  empty_refresh_request uuid := 'af401001-1000-4000-8000-000000000038';
  round_id uuid;
  second_round_id uuid;
  empty_round_id uuid;
  board text[] := array[
    'C','A','T','R','E','E',
    'A','A','R','I','V','E',
    'A','N','I','M','A','L',
    'S','T','O','N','E','S',
    'B','R','I','G','H','T',
    'W','O','R','D','S','X'
  ];
  next_board text[] := array_fill('Z'::text, array[36]);
  started jsonb;
  refreshed jsonb;
  replay jsonb;
  state jsonb;
  receipt jsonb;
  words_five jsonb := jsonb_build_array(
    jsonb_build_object('word','CAT','length_coins',2,'word_bonus_coins',2,'coins',4),
    jsonb_build_object('word','TREE','length_coins',6,'word_bonus_coins',2,'coins',8),
    jsonb_build_object('word','RIVER','length_coins',10,'word_bonus_coins',2,'coins',12),
    jsonb_build_object('word','ANIMAL','length_coins',18,'word_bonus_coins',2,'coins',20),
    jsonb_build_object('word','ANIMALS','length_coins',28,'word_bonus_coins',2,'coins',30)
  );
  word_one jsonb := jsonb_build_array(
    jsonb_build_object('word','CAT','length_coins',2,'word_bonus_coins',2,'coins',4)
  );
  expected_coin_multiplier integer;
  before_balance integer;
  after_balance integer;
begin
  if current_database() <> 'beast_fusion_test'
    and coalesce(current_setting('app.word_rush_test_mode', true), '') <> 'on' then
    raise exception 'Disposable test DB required';
  end if;
  insert into auth.users(id,email,raw_user_meta_data)
  values(uid,'word-rush-double-refresh@game.test','{"username":"WordRushDoubleRefresh"}')
  on conflict(id) do nothing;

  started := public.bf_word_rush_start(uid,start_request,6,board);
  round_id := (started->>'round_id')::uuid;
  before_balance := coalesce((select balance from public.bf_wallets where user_id=uid),0);
  expected_coin_multiplier := case when public.bf_is_double_reward_weekend(clock_timestamp()) then 2 else 1 end;

  refreshed := public.bf_word_rush_refresh(uid,round_id,refresh_request,words_five,next_board);
  if (refreshed->>'cleared_boards')::integer <> 0
    or (refreshed->>'started_at')::timestamptz <> (started->>'started_at')::timestamptz
    or (refreshed->>'duration_seconds')::integer <> 120
    or jsonb_array_length(refreshed->'board') <> 36 then
    raise exception 'The optional refresh changed the timer or cleared-board count';
  end if;

  replay := public.bf_word_rush_refresh(
    uid,round_id,refresh_request,
    jsonb_build_array(jsonb_build_object('word','NOT-A-RETRY','length_coins',0,'word_bonus_coins',0,'coins',0)),
    board
  );
  if replay <> refreshed then
    raise exception 'Retrying the same refresh request did not return its original board';
  end if;

  begin
    perform public.bf_word_rush_refresh(uid,round_id,replay_request,'[]'::jsonb,board);
    raise exception 'A second one-time refresh unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm = 'A second one-time refresh unexpectedly succeeded' then raise; end if;
    if sqlerrm <> 'The one-time Word Rush refresh was already used' then raise; end if;
  end;

  state := public.bf_word_rush_get(uid,round_id);
  if (state->>'manual_refresh_used')::boolean is not true
    or (state->>'cleared_board_count')::integer <> 0
    or jsonb_array_length(state->'cleared_words') <> 5
    or state->'last_manual_refresh_request_id' <> to_jsonb(refresh_request::text) then
    raise exception 'The refresh use or previously found words were not saved';
  end if;

  update public.bf_word_rush_rounds
  set started_at = clock_timestamp() - interval '121 seconds'
  where id = round_id and user_id = uid;
  receipt := jsonb_build_object(
    'round_id', round_id,
    'word_count', 5,
    'length_coins', 64,
    'word_bonus_coins', 10,
    'five_word_bonus_coins', 10,
    'full_board_bonus_coins', 0,
    'current_board_cleared', false,
    'coins', 84,
    'words', '[]'::jsonb
  );
  replay := public.bf_word_rush_settle(uid,round_id,gen_random_uuid(),receipt);
  if (replay->>'coins')::integer <> 84
    or (replay->>'balance')::integer <> before_balance + 84 * expected_coin_multiplier
    or jsonb_array_length(replay->'words') <> 5 then
    raise exception 'The doubled payout did not include words saved by a manual refresh: result %, starting balance %', replay, before_balance;
  end if;
  replay := public.bf_word_rush_settle(uid,round_id,gen_random_uuid(),receipt);
  select balance into after_balance from public.bf_wallets where user_id=uid;
  if after_balance <> before_balance + 84 * expected_coin_multiplier
    or (select count(*) from public.bf_coin_events where user_id=uid and event_key='word-rush:'||round_id::text) <> 1 then
    raise exception 'Retrying the doubled settlement credited coins more than once';
  end if;

  started := public.bf_word_rush_start(uid,second_start_request,6,board);
  second_round_id := (started->>'round_id')::uuid;
  perform public.bf_word_rush_advance(uid,second_round_id,second_advance_request,word_one,next_board);
  update public.bf_word_rush_rounds
  set started_at = clock_timestamp() - interval '121 seconds'
  where id = second_round_id and user_id = uid;
  receipt := jsonb_build_object(
    'round_id', second_round_id,
    'word_count', 1,
    'length_coins', 2,
    'word_bonus_coins', 2,
    'five_word_bonus_coins', 0,
    'full_board_bonus_coins', 1000,
    'current_board_cleared', false,
    'coins', 1004,
    'words', '[]'::jsonb
  );
  replay := public.bf_word_rush_settle(uid,second_round_id,gen_random_uuid(),receipt);
  if (replay->>'coins')::integer <> 1004
    or (replay->>'full_board_bonus_coins')::integer <> 1000
    or (select balance from public.bf_wallets where user_id=uid) <> after_balance + 1004 * expected_coin_multiplier then
    raise exception 'The doubled full-board bonus or board-clear payout was incorrect';
  end if;

  started := public.bf_word_rush_start(uid,empty_start_request,6,board);
  empty_round_id := (started->>'round_id')::uuid;
  refreshed := public.bf_word_rush_refresh(uid,empty_round_id,empty_refresh_request,'[]'::jsonb,next_board);
  state := public.bf_word_rush_get(uid,empty_round_id);
  if (state->>'manual_refresh_used')::boolean is not true
    or jsonb_array_length(state->'cleared_words') <> 0
    or (refreshed->>'cleared_boards')::integer <> 0 then
    raise exception 'The one-time refresh could not be used before finding a word';
  end if;

  if has_function_privilege('authenticated','public.bf_word_rush_refresh(uuid,uuid,uuid,jsonb,text[])','execute')
    or has_function_privilege('anon','public.bf_word_rush_refresh(uuid,uuid,uuid,jsonb,text[])','execute') then
    raise exception 'Word Rush refresh must remain service-only';
  end if;
end;
$test$;
rollback;
