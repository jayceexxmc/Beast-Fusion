\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_run uuid;
  v_start jsonb;
  v_power_copy uuid;
  v_element_copy uuid;
  v_power_request uuid:=gen_random_uuid();
  v_stale_request uuid:=gen_random_uuid();
  v_retry_request uuid:=gen_random_uuid();
  v_element_request uuid:=gen_random_uuid();
  v_result jsonb;
  v_replay jsonb;
  v_rogue_points integer;
  v_purchase_count integer;
  v_card_power integer;
  v_added_elements integer;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'roguelite-upgrade-prices-'||v_user||'@test.invalid','{"username":"RogueUpgradePricesQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance)
    values(v_user,10000)
    on conflict(user_id) do update set balance=10000;

  v_start:=public.bf_roguelite_start(gen_random_uuid());
  v_run:=(v_start->'run'->>'id')::uuid;
  select deck_copy_ids[1] into v_power_copy
  from public.bf_complex_roguelite_runs where id=v_run;
  v_element_copy:=v_power_copy;
  update public.bf_complex_roguelite_runs set rogue_points=100 where id=v_run;

  v_result:=public.bf_roguelite_action(
    v_power_request,'upgrade_card',jsonb_build_object('copy_id',v_power_copy,'upgrade','power','expected_cost',10)
  );
  if (v_result->'run'->>'rogue_points')::integer<>90
    or (v_result->'run'->'upgrades'->>'power_upgrade_purchases')::integer<>1
    or (v_result->'run'->'card_modifiers'->v_power_copy::text->>'power')::integer<>1 then
    raise exception 'The first Power upgrade must cost 10 RP and increment its per-run purchase counter.';
  end if;

  v_replay:=public.bf_roguelite_action(
    v_power_request,'upgrade_card',jsonb_build_object('copy_id',v_power_copy,'upgrade','power','expected_cost',10)
  );
  if v_replay is distinct from v_result
    or (select rogue_points from public.bf_complex_roguelite_runs where id=v_run)<>90
    or (select (upgrades->>'power_upgrade_purchases')::integer
        from public.bf_complex_roguelite_runs where id=v_run)<>1 then
    raise exception 'Retrying a successful Power upgrade must replay without charging again.';
  end if;

  v_result:=public.bf_roguelite_action(
    gen_random_uuid(),'upgrade_card',jsonb_build_object('copy_id',v_power_copy,'upgrade','power','expected_cost',20)
  );
  if (v_result->'run'->>'rogue_points')::integer<>70
    or (v_result->'run'->'upgrades'->>'power_upgrade_purchases')::integer<>2 then
    raise exception 'The second Power upgrade must cost 20 RP.';
  end if;
  v_result:=public.bf_roguelite_action(
    gen_random_uuid(),'upgrade_card',jsonb_build_object('copy_id',v_power_copy,'upgrade','power','expected_cost',30)
  );
  if (v_result->'run'->>'rogue_points')::integer<>40
    or (v_result->'run'->'upgrades'->>'power_upgrade_purchases')::integer<>3 then
    raise exception 'The third Power upgrade must cost 30 RP.';
  end if;

  update public.bf_complex_roguelite_runs set rogue_points=100 where id=v_run;
  begin
    perform public.bf_roguelite_action(
      v_stale_request,'upgrade_card',jsonb_build_object('copy_id',v_power_copy,'upgrade','power','expected_cost',30)
    );
    raise exception 'A stale price confirmation was accepted.';
  exception when others then
    if sqlerrm not like '%upgrade price changed%' then raise; end if;
  end;
  if (select rogue_points from public.bf_complex_roguelite_runs where id=v_run)<>100
    or (select (upgrades->>'power_upgrade_purchases')::integer
        from public.bf_complex_roguelite_runs where id=v_run)<>3 then
    raise exception 'A stale price confirmation charged RP or advanced the Power counter.';
  end if;

  update public.bf_complex_roguelite_runs set rogue_points=39 where id=v_run;
  begin
    perform public.bf_roguelite_action(
      v_retry_request,'upgrade_card',jsonb_build_object('copy_id',v_power_copy,'upgrade','power','expected_cost',40)
    );
    raise exception 'The fourth Power upgrade was accepted with only 39 RP.';
  exception when others then
    if sqlerrm not like '%need 1 more Rogue Points%' then raise; end if;
  end;
  select rogue_points,(upgrades->>'power_upgrade_purchases')::integer,
    (card_modifiers->v_power_copy::text->>'power')::integer
  into v_rogue_points,v_purchase_count,v_card_power
  from public.bf_complex_roguelite_runs where id=v_run;
  if v_rogue_points<>39 or v_purchase_count<>3 or v_card_power<>3 then
    raise exception 'An unaffordable Power purchase spent RP or changed the card.';
  end if;

  update public.bf_complex_roguelite_runs set rogue_points=40 where id=v_run;
  v_result:=public.bf_roguelite_action(
    v_retry_request,'upgrade_card',jsonb_build_object('copy_id',v_power_copy,'upgrade','power','expected_cost',40)
  );
  if (v_result->'run'->>'rogue_points')::integer<>0
    or (v_result->'run'->'upgrades'->>'power_upgrade_purchases')::integer<>4
    or (v_result->'run'->'card_modifiers'->v_power_copy::text->>'power')::integer<>4 then
    raise exception 'A failed purchase could not be safely retried once the balance became sufficient.';
  end if;

  update public.bf_complex_roguelite_runs set rogue_points=70 where id=v_run;
  v_result:=public.bf_roguelite_action(
    v_element_request,'upgrade_card',jsonb_build_object('copy_id',v_element_copy,'upgrade','element','expected_cost',70)
  );
  if (v_result->'run'->>'rogue_points')::integer<>0
    or jsonb_array_length(v_result->'run'->'card_modifiers'->v_element_copy::text->'elements')<>1 then
    raise exception 'Add Element must cost exactly 70 RP and apply one element.';
  end if;

  v_replay:=public.bf_roguelite_action(
    v_element_request,'upgrade_card',jsonb_build_object('copy_id',v_element_copy,'upgrade','element','expected_cost',70)
  );
  if v_replay is distinct from v_result
    or (select rogue_points from public.bf_complex_roguelite_runs where id=v_run)<>0
    or (select jsonb_array_length(card_modifiers->v_element_copy::text->'elements')
        from public.bf_complex_roguelite_runs where id=v_run)<>1 then
    raise exception 'Retrying Add Element must not charge again or add another element.';
  end if;

  update public.bf_complex_roguelite_runs set rogue_points=69 where id=v_run;
  begin
    perform public.bf_roguelite_action(
      gen_random_uuid(),'upgrade_card',jsonb_build_object('copy_id',v_element_copy,'upgrade','element','expected_cost',70)
    );
    raise exception 'Add Element was accepted with only 69 RP.';
  exception when others then
    if sqlerrm not like '%need 1 more Rogue Points%' then raise; end if;
  end;
  select rogue_points,
    jsonb_array_length(card_modifiers->v_element_copy::text->'elements')
  into v_rogue_points,v_added_elements
  from public.bf_complex_roguelite_runs where id=v_run;
  if v_rogue_points<>69 or v_added_elements<>1 then
    raise exception 'An unaffordable Add Element purchase spent RP or changed the card.';
  end if;

  raise notice 'PASS: Power upgrades cost 10/20/30/40 RP globally per run; Add Element costs 70 RP; retries and insufficient balances preserve RP and card state.';
end
$test$;
rollback;
