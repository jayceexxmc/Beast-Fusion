\set ON_ERROR_STOP on
begin;
do $test$
declare
  uid uuid := gen_random_uuid();
  start_request uuid := gen_random_uuid();
  purchase_request uuid := gen_random_uuid();
  started jsonb;
  purchased jsonb;
  replay jsonb;
  initial_ids uuid[];
  balance_after integer;
  balance_after_purchase integer;
  purchase_events integer;
  purchase_amount integer;
  card_count integer;
  unique_count integer;
  max_rarity_count integer;
begin
  if current_database()<>'beast_fusion_test' then raise exception 'Disposable test DB required'; end if;
  insert into auth.users(id,email,raw_user_meta_data)
    values(uid,'roguelite-purchase-'||uid||'@test.invalid','{"username":"RoguePurchaseQA"}');
  perform set_config('request.jwt.claim.sub',uid::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();

  insert into public.bf_wallets(user_id,balance) values(uid,5000)
    on conflict(user_id) do update set balance=5000;
  started:=public.bf_roguelite_start(start_request);
  select array_agg((card->>'id')::uuid) into initial_ids
    from jsonb_array_elements(started->'draft_pack') card;
  if cardinality(initial_ids)<>16 then
    raise exception 'Run entry must create the initial 16-card roster before purchasing another pack';
  end if;

  -- Leave the starting deck intact, but make every remaining active candidate
  -- Common so this purchase proves shop Draft Packs can exceed five of one
  -- rarity rather than relying on a lucky random draw.
  update public.bf_animal_catalog catalog
  set rarity='common'
  where catalog.id in (select active.id from public.bf_active_animal_catalog active)
    and not exists(
      select 1 from public.cards owned
      where owned.owner_id=uid
        and owned.id=any(initial_ids)
        and owned.source_catalog_id=catalog.id
    );

  purchased:=public.bf_roguelite_action(
    purchase_request,'buy_shop_item','{"item_id":"draft_pack_16"}'::jsonb
  );
  select balance into balance_after from public.bf_wallets where user_id=uid;

  select jsonb_array_length(purchased->'draft_pack'),
    count(distinct card->>'id')
    into card_count,unique_count
    from jsonb_array_elements(purchased->'draft_pack') card;
  if card_count<>16 then
    raise exception 'A purchased Draft Pack must return all 16 cards for the reveal';
  end if;
  if unique_count<>16 then
    raise exception 'The purchased Draft Pack should contain 16 distinct card identities';
  end if;
  select max(rarity_count) into max_rarity_count
  from (
    select count(*) as rarity_count
    from jsonb_array_elements(purchased->'draft_pack') card
    group by card->>'rarity'
  ) rarity_totals;
  if max_rarity_count<>16 then
    raise exception 'A shop Draft Pack must allow all 16 cards to share one rarity';
  end if;
  if exists(
    select 1 from jsonb_array_elements(purchased->'draft_pack') card
    where (card->>'id')::uuid=any(initial_ids)
  ) then
    raise exception 'The purchased Draft Pack should add cards not already in the run';
  end if;
  select count(*),coalesce(sum(amount),0) into purchase_events,purchase_amount
  from public.bf_coin_events
  where user_id=uid and event_key=('roguelite-purchase:'||purchase_request::text);
  if purchase_events<>1 or purchase_amount<>-1000 then
    raise exception 'The purchased Draft Pack must record exactly one 1,000-coin charge';
  end if;
  balance_after_purchase:=balance_after;

  replay:=public.bf_roguelite_action(
    purchase_request,'buy_shop_item','{"item_id":"draft_pack_16"}'::jsonb
  );
  if replay->'draft_pack'<>purchased->'draft_pack' then
    raise exception 'Retrying the same purchase must return the exact same 16-card reveal';
  end if;
  select balance into balance_after from public.bf_wallets where user_id=uid;
  if balance_after<>balance_after_purchase then
    raise exception 'Retrying a Draft Pack purchase must not change the wallet balance';
  end if;
end
$test$;
rollback;
