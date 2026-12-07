begin;
set local statement_timeout='60s';
set local lock_timeout='3s';
do $test$
declare
 uid uuid:=gen_random_uuid();request uuid;legacy_request uuid:=gen_random_uuid();
 cfg jsonb;result jsonb;state jsonb;key text;cost integer;balance_before integer;
 stock_before integer;checked integer:=0;negative_events bigint;
begin
 insert into auth.users(id,email,raw_user_meta_data)
  values(uid,uid::text||'@example.test',jsonb_build_object('username','CrateBonus'||left(uid::text,8)));
 perform set_config('request.jwt.claim.sub',uid::text,true);
 perform public.initialize_profile();
 state:=public.bf_economy_state();
 if state->'crate_purchase_bonus' is distinct from jsonb_build_object('buy',10,'free',1)
  then raise exception 'Promotion capability is missing';end if;
 for cfg in select value from jsonb_array_elements(state->'crates')
   where coalesce((value->>'available')::boolean,false)
     and coalesce((value->>'enabled')::boolean,true)
     and not coalesce((value->>'reward_only')::boolean,false)
 loop
  key:=cfg->>'key';cost:=(cfg->>'cost')::integer;
  request:=gen_random_uuid();
  update public.bf_wallets set balance=cost*100 where user_id=uid;
  select coalesce((public.bf_economy_state()->'crate_inventory'->>key)::integer,0) into stock_before;
  select balance into balance_before from public.bf_wallets where user_id=uid;
  result:=public.bf_purchase_crate_inventory(request,10,key);
  if result->'purchase' is distinct from jsonb_build_object('crate_key',key,'paid_quantity',10,'bonus_quantity',1,'received_quantity',11)
    or (select balance from public.bf_wallets where user_id=uid)<>balance_before-cost*10
    or (select quantity from public.bf_crate_inventory where user_id=uid and crate_key=key)<>stock_before+11
   then raise exception 'Incorrect price or bonus for %',key;end if;
  result:=public.bf_purchase_crate_inventory(request,10,key);
  if (result#>>'{change,already_applied}')::boolean is not true
    or result->'purchase' is distinct from jsonb_build_object('crate_key',key,'paid_quantity',10,'bonus_quantity',1,'received_quantity',11)
    or (select balance from public.bf_wallets where user_id=uid)<>balance_before-cost*10
    or (select quantity from public.bf_crate_inventory where user_id=uid and crate_key=key)<>stock_before+11
   then raise exception 'Retry duplicated a charge or free crate for %',key;end if;
  begin
   perform public.bf_purchase_crate_inventory(request,9,key);
   raise exception 'Receipt mismatch was accepted';
  exception when others then
   if sqlerrm not like '%different details%' then raise;end if;
  end;
  for i in 1..2 loop
   result:=public.bf_purchase_crate_inventory(gen_random_uuid(),5,key);
   if result->'purchase' is distinct from jsonb_build_object('crate_key',key,'paid_quantity',5,'bonus_quantity',0,'received_quantity',5)
    then raise exception 'Separate five-crate purchases must not earn a bonus';end if;
  end loop;
  checked:=checked+1;
 end loop;
 if checked=0 then raise exception 'No purchasable crates tested';end if;

 -- A receipt from before the promotion must replay its actual original quantity.
 cost:=(public.bf_crate_config('wild')->>'cost')::integer;
 insert into public.bf_crate_inventory_purchases(user_id,request_id,crate_key,quantity,cost)
  values(uid,legacy_request,'wild',10,cost*10);
 select quantity into stock_before from public.bf_crate_inventory where user_id=uid and crate_key='wild';
 select balance into balance_before from public.bf_wallets where user_id=uid;
 result:=public.bf_purchase_crate_inventory(legacy_request,10,'wild');
 if result->'purchase' is distinct from jsonb_build_object('crate_key','wild','paid_quantity',10,'bonus_quantity',0,'received_quantity',10)
   or (select quantity from public.bf_crate_inventory where user_id=uid and crate_key='wild')<>stock_before
   or (select balance from public.bf_wallets where user_id=uid)<>balance_before
  then raise exception 'Historical purchase changed on replay';end if;

 update public.bf_wallets set balance=0 where user_id=uid;
 begin
  perform public.bf_purchase_crate_inventory(gen_random_uuid(),10,'wild');
  raise exception 'Insufficient balance accepted';
 exception when others then
  if sqlerrm not like '%Not enough coins%' then raise;end if;
 end;
 if (select quantity from public.bf_crate_inventory where user_id=uid and crate_key='wild')<>stock_before
  then raise exception 'Failed purchase changed inventory';end if;

 update public.bf_wallets set balance=cost*100 where user_id=uid;
 update public.bf_crate_inventory set quantity=999990 where user_id=uid and crate_key='wild';
 begin
  perform public.bf_purchase_crate_inventory(gen_random_uuid(),10,'wild');
  raise exception 'Inventory overflow accepted';
 exception when others then
  if sqlerrm not like '%inventory limit%' then raise;end if;
 end;
 if (select quantity from public.bf_crate_inventory where user_id=uid and crate_key='wild')<>999990
   or (select balance from public.bf_wallets where user_id=uid)<>cost*100
  then raise exception 'Overflow purchase partially committed';end if;
 update public.bf_crate_inventory set quantity=11 where user_id=uid and crate_key='wild';
 select count(*) into negative_events from public.bf_coin_events where user_id=uid and amount<0;
 request:=gen_random_uuid();
 result:=public.bf_open_crate_inventory(request,11,'wild');
 if jsonb_array_length(result->'openings') is distinct from 11
   or (select quantity from public.bf_crate_inventory where user_id=uid and crate_key='wild')<>0
   or (select count(*) from public.bf_coin_events where user_id=uid and amount<0)<>negative_events
  then raise exception 'Could not open all eleven crates without another charge';end if;
 result:=public.bf_open_crate_inventory(request,11,'wild');
 if (result#>>'{change,already_applied}')::boolean is not true or jsonb_array_length(result->'openings') is distinct from 11
  then raise exception 'Eleven-crate opening retry did not recover the receipt';end if;
 raise notice 'Checked % purchasable crate types',checked;
end $test$;
rollback;
select 'Crate bonus passed: each purchasable type, paid cost, exactly-once retry, separate small purchases, historical receipts, insufficient funds, inventory cap and all 11 opening together; fixtures rolled back.' as result;
