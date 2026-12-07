\set ON_ERROR_STOP on
begin;
do $test$
declare
  uid uuid := 'af401001-1000-4000-8000-000000000011';
  start_request uuid := 'af401001-1000-4000-8000-000000000012';
  advance_request uuid := 'af401001-1000-4000-8000-000000000013';
  second_advance_request uuid := 'af401001-1000-4000-8000-000000000014';
  no_clear_start_request uuid := 'af401001-1000-4000-8000-000000000015';
  large_start_request uuid := 'af401001-1000-4000-8000-000000000016';
  large_advance_request uuid := 'af401001-1000-4000-8000-000000000017';
  round_id uuid;
  no_clear_round_id uuid;
  large_round_id uuid;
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
  advanced jsonb;
  replay jsonb;
  state jsonb;
  receipt jsonb;
  many_words jsonb;
  before_balance integer;
  after_balance integer;
  cat jsonb := jsonb_build_array(
    jsonb_build_object('word','cat','length_coins',1,'word_bonus_coins',1,'coins',2)
  );
begin
  if current_database() <> 'beast_fusion_test' then raise exception 'Disposable test DB required'; end if;
  insert into auth.users(id,email,raw_user_meta_data)
  values(uid,'word-rush-full-board@game.test','{"username":"WordRushClearTester"}')
  on conflict(id) do nothing;

  started := public.bf_word_rush_start(uid,start_request,6,board);
  round_id := (started->>'round_id')::uuid;
  if (started->>'duration_seconds')::integer <> 120
    or jsonb_array_length(started->'board') <> 36 then
    raise exception 'Word Rush 6x6 round setup was incorrect';
  end if;
  before_balance := coalesce((select balance from public.bf_wallets where user_id=uid),0);

  advanced := public.bf_word_rush_advance(uid,round_id,advance_request,cat,next_board);
  replay := public.bf_word_rush_advance(
    uid,round_id,advance_request,
    jsonb_build_array(jsonb_build_object('word','not-the-first-request')),
    array_fill('A'::text,array[36])
  );
  if replay <> advanced or (replay->>'cleared_boards')::integer <> 1
    or jsonb_array_length(replay->'board') <> 36 then
    raise exception 'A retried board-advance request was not idempotent';
  end if;

  -- A repeated word on another cleared board is credited only once.
  perform public.bf_word_rush_advance(uid,round_id,second_advance_request,cat,board);
  state := public.bf_word_rush_get(uid,round_id);
  if (state->>'cleared_board_count')::integer <> 2
    or jsonb_array_length(state->'cleared_words') <> 1 then
    raise exception 'Cleared boards or unique round words were not retained';
  end if;
  update public.bf_word_rush_rounds
  set started_at = clock_timestamp() - interval '121 seconds'
  where id = round_id and user_id = uid;

  receipt := jsonb_build_object(
    'round_id', round_id,
    'word_count', 1,
    'length_coins', 1,
    'word_bonus_coins', 1,
    'five_word_bonus_coins', 0,
    'full_board_bonus_coins', 500,
    'current_board_cleared', false,
    'coins', 502,
    'words', '[]'::jsonb
  );
  replay := public.bf_word_rush_settle(uid,round_id,gen_random_uuid(),receipt);
  if (replay->>'coins')::integer <> 502
    or (replay->>'full_board_bonus_coins')::integer <> 500
    or jsonb_array_length(replay->'words') <> 1
    or (replay->>'balance')::integer <> before_balance + 502 then
    raise exception 'Word Rush full-board bonus or archived words were incorrect';
  end if;
  replay := public.bf_word_rush_settle(uid,round_id,gen_random_uuid(),receipt);
  select balance into after_balance from public.bf_wallets where user_id = uid;
  if after_balance <> before_balance + 502
    or (select count(*) from public.bf_coin_events where user_id=uid and event_key='word-rush:'||round_id::text) <> 1 then
    raise exception 'Retrying settlement duplicated the full-board bonus';
  end if;

  started := public.bf_word_rush_start(uid,large_start_request,6,board);
  large_round_id := (started->>'round_id')::uuid;
  select jsonb_agg(jsonb_build_object(
    'word','testword-'||n,
    'length_coins',1,
    'word_bonus_coins',1,
    'coins',2
  ) order by n)
  into many_words
  from generate_series(1,1001) n;
  perform public.bf_word_rush_advance(uid,large_round_id,large_advance_request,many_words,next_board);
  state := public.bf_word_rush_get(uid,large_round_id);
  if jsonb_array_length(state->'cleared_words') <> 1001 then
    raise exception 'A generated board with more than 1,000 possible words was truncated';
  end if;

  started := public.bf_word_rush_start(uid,no_clear_start_request,6,board);
  no_clear_round_id := (started->>'round_id')::uuid;
  update public.bf_word_rush_rounds
  set started_at = clock_timestamp() - interval '121 seconds'
  where id = no_clear_round_id and user_id = uid;
  receipt := jsonb_build_object(
    'round_id', no_clear_round_id,
    'word_count', 0,
    'length_coins', 0,
    'word_bonus_coins', 0,
    'five_word_bonus_coins', 0,
    'full_board_bonus_coins', 0,
    'current_board_cleared', false,
    'coins', 0,
    'words', '[]'::jsonb
  );
  replay := public.bf_word_rush_settle(uid,no_clear_round_id,gen_random_uuid(),receipt);
  if (replay->>'full_board_bonus_coins')::integer <> 0
    or (select balance from public.bf_wallets where user_id = uid) <> after_balance then
    raise exception 'A round without a cleared board received the full-board bonus';
  end if;

  if has_function_privilege('authenticated','public.bf_word_rush_advance(uuid,uuid,uuid,jsonb,text[])','execute')
    or has_function_privilege('anon','public.bf_word_rush_advance(uuid,uuid,uuid,jsonb,text[])','execute') then
    raise exception 'Word Rush board advance must remain service-only';
  end if;
end;
$test$;
rollback;
