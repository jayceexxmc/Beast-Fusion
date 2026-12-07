\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_fixture_run uuid:='80800000-0000-0000-0000-000000000008';
  v_user uuid:=gen_random_uuid();
  v_run uuid;
  v_shop jsonb;
  v_offer jsonb;
  v_error text;
  v_stale_request uuid:=gen_random_uuid();
  v_purchase_request uuid:=gen_random_uuid();
  v_purchase jsonb;
  v_replay jsonb;
  v_shop_definition text;
  v_action_definition text;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;

  -- Existing unpurchased offers rise by 20; purchased offers remain untouched.
  select pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure)
    into v_shop_definition;
  select pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure)
    into v_action_definition;
  if strpos(v_shop_definition,'else 30 end)+50 /* roguelite_relic_price_increase_760 */ /* roguelite_relic_price_increase_808 */')=0
    or strpos(v_shop_definition,'''price_version'',808,''kind'',''relic''')=0
    or strpos(v_action_definition,'roguelite_relic_price_confirmation_808')=0
    or strpos(v_action_definition,'item->>''kind'' in (''ability_mythic_pack'',''relic'')')=0 then
    raise exception 'The updated Rogue Run relic shop pricing or price confirmation is missing.';
  end if;

  select offer into v_offer
  from public.bf_complex_roguelite_runs r
  cross join lateral jsonb_array_elements(r.shop) offers(offer)
  where r.id=v_fixture_run and offer->>'id'='last_resort';
  if (v_offer->>'cost')::integer<>110 or (v_offer->>'price_version')::integer<>808 then
    raise exception 'The existing unpurchased relic offer was not raised from 90 to 110 RP: %',v_offer;
  end if;

  select offer into v_offer
  from public.bf_complex_roguelite_runs r
  cross join lateral jsonb_array_elements(r.shop) offers(offer)
  where r.id=v_fixture_run and offer->>'id'='lucky_purse';
  if (v_offer->>'cost')::integer<>118
    or (v_offer->>'original_cost')::integer<>140
    or not coalesce((v_offer->>'mystery_discount')::boolean,false)
    or (v_offer->>'price_version')::integer<>808 then
    raise exception 'The discounted relic offer did not preserve its +20 RP price update: %',v_offer;
  end if;

  select offer into v_offer
  from public.bf_complex_roguelite_runs r
  cross join lateral jsonb_array_elements(r.shop) offers(offer)
  where r.id=v_fixture_run and offer->>'id'='victory_dividend';
  if (v_offer->>'cost')::integer<>180 or v_offer ? 'price_version' then
    raise exception 'A purchased relic offer should not be repriced: %',v_offer;
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,'roguelite-relic-purchase-'||v_user||'@test.invalid','{"username":"RelicPriceQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();

  insert into public.bf_complex_roguelite_runs(user_id,rogue_points,saved_relic_ids)
  values(v_user,109,array['last_resort','lucky_purse','victory_dividend'])
  returning id into v_run;

  v_shop:=public.bf_roguelite_refresh_shop(v_run);
  if (select count(*) from jsonb_array_elements(v_shop) offer where offer->>'kind'='relic')<>3 then
    raise exception 'The shop did not return all three pinned relic price fixtures: %',v_shop;
  end if;

  select offer into v_offer from jsonb_array_elements(v_shop) offers(offer)
  where offer->>'id'='last_resort';
  if v_offer is null or (v_offer->>'cost')::integer<>110
    or (v_offer->>'price_version')::integer<>808 then
    raise exception 'Last Resort should display its updated 110 RP price: %',v_offer;
  end if;
  select offer into v_offer from jsonb_array_elements(v_shop) offers(offer)
  where offer->>'id'='lucky_purse';
  if (v_offer->>'cost')::integer<>140 then
    raise exception 'Lucky Purse should display its updated 140 RP base price: %',v_offer;
  end if;
  select offer into v_offer from jsonb_array_elements(v_shop) offers(offer)
  where offer->>'id'='victory_dividend';
  if (v_offer->>'cost')::integer<>200 then
    raise exception 'Victory Dividend should display its updated 200 RP special price: %',v_offer;
  end if;

  update public.bf_complex_roguelite_runs set shop=v_shop where id=v_run;

  v_error:=null;
  begin
    perform public.bf_roguelite_action(
      v_stale_request,'buy_shop_item',
      jsonb_build_object('item_id','last_resort','expected_cost',90)
    );
  exception when others then
    v_error:=sqlerrm;
  end;
  if v_error is null or v_error not like '%item price changed%' then
    raise exception 'A stale displayed relic price should be rejected, got: %',v_error;
  end if;

  v_error:=null;
  begin
    perform public.bf_roguelite_action(
      v_purchase_request,'buy_shop_item',
      jsonb_build_object('item_id','last_resort','expected_cost',110)
    );
  exception when others then
    v_error:=sqlerrm;
  end;
  if v_error is null or v_error not like '%You need 1 more Rogue Points%' then
    raise exception 'The 109-RP balance should not buy a 110-RP relic, got: %',v_error;
  end if;

  if (select rogue_points from public.bf_complex_roguelite_runs where id=v_run)<>109
    or jsonb_array_length((select relics from public.bf_complex_roguelite_runs where id=v_run))<>0
    or exists(
      select 1 from jsonb_array_elements(
        (select shop from public.bf_complex_roguelite_runs where id=v_run)
      ) offer
      where offer->>'id'='last_resort' and coalesce((offer->>'purchased')::boolean,false)
    ) then
    raise exception 'An unaffordable relic purchase changed RP, inventory, or shop state.';
  end if;

  update public.bf_complex_roguelite_runs set rogue_points=110 where id=v_run;
  v_purchase:=public.bf_roguelite_action(
    v_purchase_request,'buy_shop_item',
    jsonb_build_object('item_id','last_resort','expected_cost',110)
  );
  if (v_purchase->'run'->>'rogue_points')::integer<>0
    or jsonb_array_length(v_purchase->'run'->'relics')<>1
    or not exists(select 1 from jsonb_array_elements(v_purchase->'run'->'relics') relic
      where relic->>'id'='last_resort')
    or not exists(select 1 from jsonb_array_elements(v_purchase->'run'->'shop') offer
      where offer->>'id'='last_resort' and (offer->>'purchased')::boolean) then
    raise exception 'The affordable relic purchase did not charge 110 RP and add exactly one relic: %',v_purchase;
  end if;

  v_replay:=public.bf_roguelite_action(
    v_purchase_request,'buy_shop_item',
    jsonb_build_object('item_id','last_resort','expected_cost',110)
  );
  if v_replay is distinct from v_purchase
    or (select rogue_points from public.bf_complex_roguelite_runs where id=v_run)<>0
    or (select count(*) from jsonb_array_elements(
      (select relics from public.bf_complex_roguelite_runs where id=v_run)
    ) relic where relic->>'id'='last_resort')<>1 then
    raise exception 'Retrying a relic purchase charged or granted it more than once.';
  end if;

  raise notice 'PASS: current and saved relic offers gain 20 RP, stale/unaffordable buys are rejected, and retries charge once.';
end
$test$;
rollback;
