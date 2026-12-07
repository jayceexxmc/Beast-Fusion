\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_run uuid;
  v_start jsonb;
  v_result jsonb;
  v_replay jsonb;
  v_shop jsonb;
  v_saved_ids text[];
  v_first_pack text;
  v_second_pack text;
  v_third_pack text;
  v_ability_pack text;
  v_old_unpinned text;
  v_new_unpinned text;
  v_coins_before integer;
  v_coin_request uuid:=gen_random_uuid();
  v_rp_request uuid:=gen_random_uuid();
  v_attempt integer;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,'roguelite-shop-pins-'||v_user||'@test.invalid','{"username":"RogueShopPinsQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance)
  values(v_user,12000)
  on conflict(user_id) do update set balance=12000;

  v_start:=public.bf_roguelite_start(gen_random_uuid());
  v_run:=(v_start->'run'->>'id')::uuid;
  if v_run is null then raise exception 'The Rogue Run test did not start.'; end if;
  v_coins_before:=(v_start->'run'->>'wallet_coins')::integer;
  update public.bf_complex_roguelite_runs set rogue_points=100 where id=v_run;

  select array_agg(offer->>'id' order by ordinal)
  into v_saved_ids
  from jsonb_array_elements(v_start->'run'->'shop')
    with ordinality as offers(offer,ordinal)
  where offer->>'kind'='pack';
  if cardinality(v_saved_ids)<>3 then
    raise exception 'The initial shop should have three rotating packs: %',v_saved_ids;
  end if;
  v_first_pack:=v_saved_ids[1];
  v_second_pack:=v_saved_ids[2];
  v_third_pack:=v_saved_ids[3];

  v_result:=public.bf_roguelite_action(
    gen_random_uuid(),'save_pack',jsonb_build_object('item_id',v_first_pack)
  );
  v_result:=public.bf_roguelite_action(
    gen_random_uuid(),'save_pack',jsonb_build_object('item_id',v_second_pack)
  );
  select array_agg(value->>'id' order by value->>'id')
  into v_saved_ids
  from jsonb_array_elements(v_result->'run'->'shop') as offers(value)
  where value->>'kind'='pack' and coalesce((value->>'saved')::boolean,false);
  if cardinality(v_saved_ids)<>2 then
    raise exception 'Players should be able to save exactly two pack offers: %',v_saved_ids;
  end if;

  begin
    perform public.bf_roguelite_action(
      gen_random_uuid(),'save_pack',jsonb_build_object('item_id',v_third_pack)
    );
    raise exception 'The shop accepted a third saved pack.';
  exception when others then
    if sqlerrm not like '%save up to two packs%' then raise; end if;
  end;

  v_old_unpinned:=v_third_pack;
  v_result:=public.bf_roguelite_action(
    v_coin_request,'reroll_shop','{"currency":"coins"}'::jsonb
  );
  if (v_result->'run'->>'wallet_coins')::integer<>v_coins_before-1000
    or (v_result->'run'->>'rogue_points')::integer<>100 then
    raise exception 'Coin rerolls should cost 1,000 coins and no Rogue Points: %',v_result->'run';
  end if;
  select array_agg(offer->>'id' order by offer->>'id')
  into v_saved_ids
  from jsonb_array_elements(v_result->'run'->'shop') as offers(offer)
  where offer->>'kind'='pack' and coalesce((offer->>'saved')::boolean,false);
  if cardinality(v_saved_ids)<>2 or not v_first_pack=any(v_saved_ids) or not v_second_pack=any(v_saved_ids) then
    raise exception 'Saved packs should survive the shop reroll: %',v_saved_ids;
  end if;
  select count(*),min(offer->>'id')
  into v_attempt,v_new_unpinned
  from jsonb_array_elements(v_result->'run'->'shop') as offers(offer)
  where offer->>'kind'='pack' and not coalesce((offer->>'saved')::boolean,false);
  if v_attempt<>1 or v_new_unpinned=v_old_unpinned then
    raise exception 'The unsaved pack slot did not rotate: old %, new %, shop %',
      v_old_unpinned,v_new_unpinned,v_result->'run'->'shop';
  end if;

  v_replay:=public.bf_roguelite_action(
    v_coin_request,'reroll_shop','{"currency":"coins"}'::jsonb
  );
  if v_replay is distinct from v_result
    or (select balance from public.bf_wallets where user_id=v_user)<>v_coins_before-1000
    or (select count(*) from public.bf_coin_events
      where user_id=v_user and event_key='roguelite-shop-reroll:'||v_coin_request::text)<>1 then
    raise exception 'A repeated coin reroll must replay without charging again.';
  end if;

  v_old_unpinned:=v_new_unpinned;
  v_result:=public.bf_roguelite_action(
    v_rp_request,'reroll_shop','{"currency":"RP"}'::jsonb
  );
  if (v_result->'run'->>'wallet_coins')::integer<>v_coins_before-1000
    or (v_result->'run'->>'rogue_points')::integer<>90 then
    raise exception 'RP rerolls should cost 10 RP and no coins: %',v_result->'run';
  end if;
  select count(*),min(offer->>'id')
  into v_attempt,v_new_unpinned
  from jsonb_array_elements(v_result->'run'->'shop') as offers(offer)
  where offer->>'kind'='pack' and not coalesce((offer->>'saved')::boolean,false);
  if v_attempt<>1 or v_new_unpinned=v_old_unpinned then
    raise exception 'A second shop refresh repeated the same unsaved pack: old %, new %',
      v_old_unpinned,v_new_unpinned;
  end if;

  v_result:=public.bf_roguelite_action(
    gen_random_uuid(),'save_pack',jsonb_build_object('item_id',v_first_pack)
  );
  select offer->>'id' into v_ability_pack
  from jsonb_array_elements(v_result->'run'->'shop') as offers(offer)
  where offer->>'kind' in ('ability_pack','ability_mythic_pack')
    and not coalesce((offer->>'purchased')::boolean,false)
  order by offer->>'id'
  limit 1;
  if v_ability_pack is null then
    raise exception 'The shop did not offer an ability pack to pin.';
  end if;
  v_result:=public.bf_roguelite_action(
    gen_random_uuid(),'save_pack',jsonb_build_object('item_id',v_ability_pack)
  );
  v_result:=public.bf_roguelite_action(
    gen_random_uuid(),'reroll_shop','{"currency":"RP"}'::jsonb
  );
  v_shop:=v_result->'run'->'shop';
  if (v_result->'run'->>'rogue_points')::integer<>80
    or (select count(*) from jsonb_array_elements(v_shop) offer
      where offer->>'kind' in ('pack','ability_pack','ability_mythic_pack')
        and coalesce((offer->>'saved')::boolean,false))<>2
    or not exists(select 1 from jsonb_array_elements(v_shop) offer
      where offer->>'id'=v_ability_pack and coalesce((offer->>'saved')::boolean,false)) then
    raise exception 'Saved ability packs should survive shop rerolls alongside other pins: %',v_shop;
  end if;

  v_shop:=public.bf_roguelite_refresh_shop(v_run);
  if (select count(*) from jsonb_array_elements(v_shop) offer where offer->>'kind'='pack')<>3 then
    raise exception 'A full refresh should keep three standard pack slots.';
  end if;

  raise notice 'PASS: two pack pins persist, unsaved pack slots rotate, and either currency rerolls idempotently.';
end
$test$;
rollback;
