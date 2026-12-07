\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_run uuid:=gen_random_uuid();
  v_battle uuid;
  v_event jsonb;
  v_shop jsonb;
  v_failed boolean:=false;
  v_attempt integer;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;
  if (select sum(weight) from public.bf_complex_roguelite_event_weights)<>100
    or (select weight from public.bf_complex_roguelite_event_weights where event_id='discount_ticket')<>5 then
    raise exception 'Discount Ticket event odds must be 5% with total event odds of 100%';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'roguelite-discount-ticket-'||v_user||'@test.invalid','{"username":"DiscountTicketQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,1000) on conflict do nothing;
  insert into public.bf_complex_roguelite_runs(id,user_id,status,rogue_points,shop)
    values(v_run,v_user,'active',49,'[
      {"id":"bonus_life","name":"Bonus Life","cost":100,"kind":"upgrade","purchased":false},
      {"id":"air_pack","name":"Air Pack","cost":20,"base_cost":20,"ticket_discount":false,"kind":"pack","purchased":false},
      {"id":"draft_pack_16","name":"16-card Draft Pack","cost":1000,"currency":"coins","kind":"draft_pack","purchased":false}
    ]'::jsonb);

  -- Bias only this transaction so the weighted event behavior is deterministic in practice.
  update public.bf_complex_roguelite_event_weights
    set weight=case when event_id='discount_ticket' then 97 else 1 end;
  for v_attempt in 1..100 loop
    insert into public.bf_complex_roguelite_battles(run_id,level,opponent_name,opponent_deck)
      values(v_run,1,'Discount Ticket QA Bot','[]'::jsonb) returning id into v_battle;
    v_event:=public.bf_roguelite_roll_event(v_run,v_battle);
    exit when v_event->>'id'='discount_ticket';
  end loop;
  if v_event->>'id'<>'discount_ticket' then
    raise exception 'Could not roll the Discount Ticket event in the high-odds test';
  end if;

  select shop into v_shop from public.bf_complex_roguelite_runs where id=v_run;
  if (v_shop->0->>'cost')::integer<>50 or (v_shop->1->>'cost')::integer<>10
    or (v_shop->2->>'cost')::integer<>500 then
    raise exception 'Discount Ticket did not halve both RP and coin prices: %',v_shop;
  end if;

  begin
    perform public.bf_roguelite_action(gen_random_uuid(),'buy_shop_item','{"item_id":"bonus_life"}'::jsonb);
  exception when others then
    if sqlerrm like 'You need % more Rogue Points%' then v_failed:=true; else raise; end if;
  end;
  if not v_failed then raise exception 'An unaffordable purchase unexpectedly succeeded'; end if;
  if (select (upgrades->>'discount_ticket')::boolean from public.bf_complex_roguelite_runs where id=v_run) is not true then
    raise exception 'An unsuccessful purchase consumed the Discount Ticket';
  end if;

  update public.bf_complex_roguelite_runs set rogue_points=100 where id=v_run;
  perform public.bf_roguelite_action(gen_random_uuid(),'buy_shop_item','{"item_id":"bonus_life"}'::jsonb);
  select shop into v_shop from public.bf_complex_roguelite_runs where id=v_run;
  if (select rogue_points from public.bf_complex_roguelite_runs where id=v_run)<>50
    or (select (upgrades->>'discount_ticket')::boolean from public.bf_complex_roguelite_runs where id=v_run) is not false
    or (v_shop->0->>'purchased')::boolean is not true
    or (v_shop->0->>'cost')::integer<>50
    or (v_shop->1->>'cost')::integer<>20
    or (v_shop->2->>'cost')::integer<>1000 then
    raise exception 'The ticket was not consumed after exactly one successful purchase: %',v_shop;
  end if;

  raise notice 'PASS: Discount Ticket odds and one-purchase half-price behavior are correct.';
end
$test$;
rollback;
