\set ON_ERROR_STOP on
begin;
do $test$
declare
  uid uuid := 'af401001-1000-4000-8000-000000000001';
  start_request uuid := 'af401001-1000-4000-8000-000000000002';
  round_id uuid;
  started jsonb;
  replay jsonb;
  receipt jsonb;
  before_balance integer;
  after_balance integer;
begin
  if current_database() <> 'beast_fusion_test' then raise exception 'Disposable test DB required'; end if;
  insert into auth.users(id,email,raw_user_meta_data)
  values(uid,'word-rush@game.test','{"username":"WordRushTester"}')
  on conflict(id) do nothing;

  started := public.bf_word_rush_start(
    uid,
    start_request,
    4,
    array['C','A','T','R','E','E','A','A','R','I','V','E','A','N','I','M']
  );
  round_id := (started->>'round_id')::uuid;
  if (started->>'duration_seconds')::integer <> 60
    or jsonb_array_length(started->'board') <> 16 then
    raise exception 'Word Rush 4x4 round setup was incorrect';
  end if;
  replay := public.bf_word_rush_start(
    uid,
    start_request,
    4,
    array_fill('Z'::text, array[16])
  );
  if replay->>'round_id' <> round_id::text or replay->'board' <> started->'board' then
    raise exception 'A retried start request created a different round';
  end if;

  before_balance := coalesce((select balance from public.bf_wallets where user_id=uid),0);
  begin
    perform public.bf_word_rush_settle(uid,round_id,gen_random_uuid(),jsonb_build_object('round_id',round_id));
    raise exception 'Word Rush settled before its timer expired';
  exception when raise_exception then
    if sqlerrm = 'Word Rush settled before its timer expired' then raise; end if;
  end;

  update public.bf_word_rush_rounds
  set started_at = clock_timestamp() - interval '61 seconds'
  where id = round_id and user_id = uid;
  receipt := jsonb_build_object(
    'round_id', round_id,
    'word_count', 5,
    'length_coins', 32,
    'word_bonus_coins', 5,
    'five_word_bonus_coins', 5,
    'coins', 42,
    'words', jsonb_build_array(
      jsonb_build_object('word','CAT','length_coins',1,'word_bonus_coins',1,'coins',2),
      jsonb_build_object('word','TREE','length_coins',3,'word_bonus_coins',1,'coins',4),
      jsonb_build_object('word','RIVER','length_coins',5,'word_bonus_coins',1,'coins',6),
      jsonb_build_object('word','ANIMAL','length_coins',9,'word_bonus_coins',1,'coins',10),
      jsonb_build_object('word','ANIMALS','length_coins',14,'word_bonus_coins',1,'coins',15)
    )
  );
  replay := public.bf_word_rush_settle(uid,round_id,gen_random_uuid(),receipt);
  if (replay->>'coins')::integer <> 42
    or (replay->>'balance')::integer <> before_balance + 42
    or (replay->>'word_count')::integer <> 5 then
    raise exception 'Combined Word Rush payout was incorrect';
  end if;

  replay := public.bf_word_rush_settle(uid,round_id,gen_random_uuid(),receipt);
  select balance into after_balance from public.bf_wallets where user_id=uid;
  if after_balance <> before_balance + 42
    or (select count(*) from public.bf_coin_events where user_id=uid and event_key='word-rush:'||round_id::text) <> 1
    or replay->>'settled_at' is null then
    raise exception 'Retrying Word Rush settlement duplicated its reward';
  end if;

  if has_function_privilege('authenticated','public.bf_word_rush_settle(uuid,uuid,uuid,jsonb)','execute')
    or has_function_privilege('anon','public.bf_word_rush_settle(uuid,uuid,uuid,jsonb)','execute') then
    raise exception 'Word Rush settlement must remain service-only';
  end if;
end;
$test$;
rollback;
