\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user uuid:='bfa60000-0000-0000-0000-000000000806';
  v_run uuid;
  v_shop jsonb;
  v_offer jsonb;
  v_result jsonb;
  v_replay jsonb;
  v_standard_request uuid:=gen_random_uuid();
  v_ability_request uuid:=gen_random_uuid();
  v_attempt integer;
  v_ability_id text;
  v_rogue_points integer;
  v_definition text;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;
  select id into v_run from public.bf_complex_roguelite_runs
  where user_id=v_user and status='active'
  order by created_at desc limit 1;
  if v_run is null then raise exception 'The pre-migration active Rogue Run fixture is missing.'; end if;

  select shop into v_shop from public.bf_complex_roguelite_runs where id=v_run;
  select offer into v_offer
  from jsonb_array_elements(v_shop) offers(offer)
  where offer->>'id'='mythic_pack' and not coalesce((offer->>'purchased')::boolean,false)
  limit 1;
  if v_offer is null
    or (v_offer->>'base_cost')::integer<>120
    or (v_offer->>'cost')::integer<>120
    or (v_offer->>'price_version')::integer<>806 then
    raise exception 'An open standard Mythic Pack was not repriced to 120 RP: %',v_offer;
  end if;
  if not exists(
    select 1 from jsonb_array_elements(v_shop) offers(offer)
    where offer->>'id'='mythic_pack'
      and coalesce((offer->>'purchased')::boolean,false)
      and (offer->>'cost')::integer=80
      and offer->>'price_version' is null
  ) then
    raise exception 'A previously purchased Mythic Pack should retain its original receipt price.';
  end if;

  select offer into v_offer
  from jsonb_array_elements(v_shop) offers(offer)
  where offer->>'kind'='ability_mythic_pack';
  if v_offer is null
    or (v_offer->>'base_cost')::integer<>120
    or (v_offer->>'original_cost')::integer<>115
    or (v_offer->>'cost')::integer<>87
    or (v_offer->>'price_version')::integer<>806
    or not coalesce((v_offer->>'mystery_discount')::boolean,false) then
    raise exception 'An open discounted Mythic Ability Pack did not keep its ticket and Mystery Merchant discounts: %',v_offer;
  end if;
  v_ability_id:=v_offer->>'ability_id';

  v_definition:=pg_get_functiondef(
    'public.bf_roguelite_rotating_pack_offers(uuid,integer,integer,integer)'::regprocedure
  );
  if strpos(v_definition,'120-p_bargain_discount-p_mythic_discount-p_ticket_discount')=0
    or strpos(v_definition,'''price_version'',806')=0 then
    raise exception 'New standard Mythic Pack offers are not generated at a 120 RP base price.';
  end if;
  v_definition:=pg_get_functiondef(
    'public.bf_roguelite_rotating_ability_pack_offers(uuid,integer,integer,integer)'::regprocedure
  );
  if strpos(v_definition,'120-p_bargain_discount-p_mythic_discount-p_ticket_discount')=0
    or strpos(v_definition,'''price_version'',806')=0 then
    raise exception 'New Mythic Ability Pack offers are not generated at a 120 RP base price.';
  end if;

  perform set_config('request.jwt.claim.sub',v_user::text,true);
  begin
    perform public.bf_roguelite_action(
      gen_random_uuid(),'buy_shop_item',
      jsonb_build_object('item_id','mythic_pack','expected_cost',80)
    );
    raise exception 'A stale Mythic Pack price was accepted.';
  exception when others then
    if position('Mythic pack price changed' in sqlerrm)=0 then raise; end if;
  end;
  if (select rogue_points from public.bf_complex_roguelite_runs where id=v_run)<>500 then
    raise exception 'Rejecting a stale Mythic Pack price changed the RP balance.';
  end if;

  update public.bf_complex_roguelite_runs set rogue_points=119 where id=v_run;
  begin
    perform public.bf_roguelite_action(
      gen_random_uuid(),'buy_shop_item',
      jsonb_build_object('item_id','mythic_pack','expected_cost',120)
    );
    raise exception 'A 120 RP Mythic Pack was purchased with only 119 RP.';
  exception when others then
    if position('need 1 more Rogue Points' in sqlerrm)=0 then raise; end if;
  end;
  if (select rogue_points from public.bf_complex_roguelite_runs where id=v_run)<>119 then
    raise exception 'An unaffordable Mythic Pack purchase changed the RP balance.';
  end if;

  update public.bf_complex_roguelite_runs set rogue_points=120 where id=v_run;
  v_result:=public.bf_roguelite_action(
    v_ability_request,'buy_shop_item',
    jsonb_build_object('item_id','ability_mythic_pack_'||v_ability_id,'expected_cost',87)
  );
  if (v_result->'run'->>'rogue_points')::integer<>33
    or (v_result->'pack_item'->>'cost')::integer<>87 then
    raise exception 'The discounted Mythic Ability Pack did not charge its updated price: %',v_result;
  end if;
  v_replay:=public.bf_roguelite_action(
    v_ability_request,'buy_shop_item',
    jsonb_build_object('item_id','ability_mythic_pack_'||v_ability_id,'expected_cost',87)
  );
  if v_replay is distinct from v_result
    or (select rogue_points from public.bf_complex_roguelite_runs where id=v_run)<>33 then
    raise exception 'Retrying a discounted Mythic Ability Pack charged RP or granted a second reward.';
  end if;

  update public.bf_complex_roguelite_runs set rogue_points=120 where id=v_run;
  v_result:=public.bf_roguelite_action(
    v_standard_request,'buy_shop_item',
    jsonb_build_object('item_id','mythic_pack','expected_cost',120)
  );
  if (v_result->'run'->>'rogue_points')::integer<>0
    or (v_result->'pack_item'->>'cost')::integer<>120
    or not exists(
      select 1 from jsonb_array_elements(v_result->'run'->'shop') offers(offer)
      where offer->>'id'='mythic_pack' and (offer->>'purchased')::boolean
    ) then
    raise exception 'The standard Mythic Pack did not charge exactly its displayed 120 RP price: %',v_result;
  end if;
  v_replay:=public.bf_roguelite_action(
    v_standard_request,'buy_shop_item',
    jsonb_build_object('item_id','mythic_pack','expected_cost',120)
  );
  if v_replay is distinct from v_result
    or (select rogue_points from public.bf_complex_roguelite_runs where id=v_run)<>0 then
    raise exception 'Retrying a Mythic Pack purchase changed the balance or reward.';
  end if;

  update public.bf_complex_roguelite_runs set shop='[]'::jsonb where id=v_run;
  for v_attempt in 1..64 loop
    v_shop:=public.bf_roguelite_rotating_pack_offers(v_run,5,10,5);
    select offer into v_offer
    from jsonb_array_elements(v_shop) offers(offer)
    where offer->>'id'='mythic_pack';
    exit when v_offer is not null;
  end loop;
  if v_offer is null
    or (v_offer->>'base_cost')::integer<>105
    or (v_offer->>'cost')::integer<>100
    or not coalesce((v_offer->>'ticket_discount')::boolean,false) then
    raise exception 'New standard Mythic Pack offers must preserve Bargain Hunter, Mythic Collector, and ticket discounts: %',v_offer;
  end if;

  v_shop:=public.bf_roguelite_rotating_ability_pack_offers(v_run,5,10,5);
  select offer into v_offer
  from jsonb_array_elements(v_shop) offers(offer)
  where offer->>'kind'='ability_mythic_pack'
  limit 1;
  if v_offer is null
    or (v_offer->>'base_cost')::integer<>105
    or (v_offer->>'cost')::integer<>100
    or not coalesce((v_offer->>'ticket_discount')::boolean,false) then
    raise exception 'New Mythic Ability Pack offers must preserve the existing discounts: %',v_offer;
  end if;

  raise notice 'PASS: both Mythic pack types use a 120 RP base, preserve discounts, reprice open offers, reject stale prices, and retry purchases safely.';
end
$test$;
rollback;
