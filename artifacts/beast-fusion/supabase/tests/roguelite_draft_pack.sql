\set ON_ERROR_STOP on
begin;
do $test$
declare
  uid uuid := gen_random_uuid();
  start_request uuid := gen_random_uuid();
  started jsonb;
  replay jsonb;
  run_id uuid;
  balance_after_start integer;
  balance_after integer;
  entry_events integer;
  entry_amount integer;
  drawn_count integer;
  distinct_cards integer;
begin
  if current_database()<>'beast_fusion_test' then raise exception 'Disposable test DB required'; end if;
  insert into auth.users(id,email,raw_user_meta_data)
    values(uid,'roguelite-draft-'||uid||'@test.invalid','{"username":"RogueDraftQA"}');
  perform set_config('request.jwt.claim.sub',uid::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();

  insert into public.bf_wallets(user_id,balance) values(uid,5000)
    on conflict(user_id) do update set balance=5000;

  started:=public.bf_roguelite_start(start_request);
  select balance into balance_after_start from public.bf_wallets where user_id=uid;
  run_id:=(started->'run'->>'id')::uuid;
  drawn_count:=jsonb_array_length(started->'draft_pack');
  select count(distinct card->>'id') into distinct_cards
    from jsonb_array_elements(started->'draft_pack') card;
  if drawn_count<>16 or jsonb_array_length(started->'run'->'deck')<>16 then
    raise exception 'Roguelite must return 16 draft cards and a 16-card run deck';
  end if;
  if distinct_cards<>16 then
    raise exception 'The starting draft must contain 16 distinct card identities';
  end if;
  if exists(
    select 1 from jsonb_array_elements(started->'draft_pack') card
    group by card->>'rarity'
    having count(*)>5
  ) then
    raise exception 'The starting Draft Pack cannot contain more than five cards of one rarity';
  end if;
  if (select count(*) from jsonb_array_elements(started->'draft_pack') card
      where card->>'rarity'='mythical')>2 then
    raise exception 'The starting Draft Pack must respect the two-Mythical deck limit';
  end if;
  perform public.bf_roguelite_validate_deck(
    run_id,
    (select array_agg((card->>'id')::uuid) from jsonb_array_elements(started->'draft_pack') card)
  );
  if exists(
    select 1 from jsonb_array_elements(started->'draft_pack') card
    where coalesce(card->>'category','')<>'Animal'
      or nullif(card->>'copies','') is null
  ) then
    raise exception 'Draft reveal is missing card collection metadata';
  end if;
  if (select count(*) from public.cards c
      where c.owner_id=uid and c.id in (
        select (card->>'id')::uuid from jsonb_array_elements(started->'draft_pack') card
      ))<1 then
    raise exception 'Draft cards were not added to the player collection';
  end if;

  replay:=public.bf_roguelite_start(start_request);
  if replay->'run'->>'id'<>run_id::text or replay->'draft_pack'<>started->'draft_pack' then
    raise exception 'Retrying the start request changed the run or draft pack';
  end if;
  select balance into balance_after from public.bf_wallets where user_id=uid;
  select count(*),coalesce(sum(amount),0) into entry_events,entry_amount from public.bf_coin_events
    where user_id=uid and event_key=('roguelite-entry:'||start_request::text);
  if balance_after<>balance_after_start then
    raise exception 'Retrying the draft changed the wallet balance from % to %',balance_after_start,balance_after;
  end if;
  if entry_events<>1 or entry_amount<>-2000 then
    raise exception 'The draft created % entry events totaling % coins instead of one 2,000-coin charge',entry_events,entry_amount;
  end if;
end
$test$;
rollback;
