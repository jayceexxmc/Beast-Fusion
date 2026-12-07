-- Run only through test-saved-crate-opening-db.cjs's disposable local clone.
-- CRATE_MIGRATION applies 212 before this suite; no live player's stock is used.
begin;
set local client_min_messages=notice;
do $test$
declare
 uid uuid:='f2120000-0000-4000-8000-000000000001';
 req uuid;result jsonb;replay jsonb;row_record record;
 inventory_before integer;food_before integer;copies_before bigint;
 expected_food integer;receipt_count integer;original_constraint text;
 failing_constraint text;opening_id uuid;stock integer;
begin
 select pg_get_constraintdef(oid) into original_constraint from pg_constraint
  where conrelid='public.bf_crate_openings'::regclass and conname='bf_crate_openings_food_check' and convalidated;
 if original_constraint is null or position('100000' in original_constraint)=0 then
  raise exception 'Candidate migration did not install the validated food range';
 end if;
 insert into auth.users(id,email,raw_user_meta_data)
 values(uid,'crate-food-qa@example.test','{"username":"crate_food_qa"}');
 perform set_config('request.jwt.claim.sub',uid::text,true);
 perform public.initialize_profile();
 perform set_config('session_replication_role','replica',true);
 insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,copies,discovery_identity)
  select uid,left(name,40),element,power,'Animal',rarity,id,species,art_seed,1,'animal:'||id
  from public.bf_animal_catalog where rarity='mythical' order by id limit 20;
 perform set_config('session_replication_role','origin',true);
 insert into public.bf_care_wallets(user_id) values(uid) on conflict do nothing;
 perform public.bf_economy_state();perform public.bf_care_tick();
 insert into public.bf_crate_inventory(user_id,crate_key,quantity)
  select uid,key,100 from public.bf_crate_types where key in('mythic','enchanted')
  on conflict(user_id,crate_key) do update set quantity=100;
 -- Keep draw counts predictable while exercising real grants, wrappers,
 -- wallets, inventory deductions, stored receipts, and request replays.
 update public.bf_crate_types set enabled=true,card_count=5,
  guaranteed_new_cards=0,guaranteed_duplicate_cards=0,bonus_copy_chance=0,
  fusion_cell_chance=0,coins_min=0,coins_max=0
  where key in('mythic','enchanted');
 update public.bf_crate_types set food_min=30,food_max=30 where key='mythic';
 -- Reproduce the exact old failure. The exception subtransaction must roll
 -- back all inventory, rewards, opening rows and idempotency receipts.
 select quantity into inventory_before from public.bf_crate_inventory where user_id=uid and crate_key='mythic';
 select food into food_before from public.bf_care_wallets where user_id=uid;
 req:=gen_random_uuid();
 alter table public.bf_crate_openings drop constraint bf_crate_openings_food_check;
 alter table public.bf_crate_openings add constraint bf_crate_openings_food_check check(food between 0 and 10);
 begin
  perform public.bf_open_crate_inventory(req,1,'mythic');
  raise exception 'Legacy ceiling unexpectedly accepted 30 food';
 exception when check_violation then
  get stacked diagnostics failing_constraint=constraint_name;
  if failing_constraint<>'bf_crate_openings_food_check' then raise;end if;
 end;
 if (select quantity from public.bf_crate_inventory where user_id=uid and crate_key='mythic')<>inventory_before
  or (select food from public.bf_care_wallets where user_id=uid)<>food_before
  or exists(select 1 from public.bf_crate_inventory_opens where user_id=uid and request_id=req) then
  raise exception 'Failed opening did not roll back cleanly';
 end if;
 alter table public.bf_crate_openings drop constraint bf_crate_openings_food_check;
 execute 'alter table public.bf_crate_openings add constraint bf_crate_openings_food_check '||original_constraint;
 raise notice 'PASS: reproduced food_check failure with 30 food; inventory and rewards rolled back.';
 for row_record in select * from (values
  ('mythic',30,1),('enchanted',20,1),
  ('mythic',0,1),('mythic',10,1),('mythic',11,1),
  ('mythic',100000,1),('mythic',30,10)
 ) cases(crate_key,food_amount,quantity) loop
  update public.bf_crate_types set food_min=row_record.food_amount,food_max=row_record.food_amount where key=row_record.crate_key;
  select quantity into inventory_before from public.bf_crate_inventory where user_id=uid and crate_key=row_record.crate_key;
  select food into food_before from public.bf_care_wallets where user_id=uid;
  req:=gen_random_uuid();
  result:=public.bf_open_crate_inventory(req,row_record.quantity,row_record.crate_key);
  expected_food:=row_record.food_amount*row_record.quantity;
  if jsonb_array_length(result->'openings')<>row_record.quantity then raise exception 'Wrong opening count';end if;
  if (select quantity from public.bf_crate_inventory where user_id=uid and crate_key=row_record.crate_key)<>inventory_before-row_record.quantity then raise exception 'Wrong inventory debit';end if;
  if (select food from public.bf_care_wallets where user_id=uid)<>food_before+expected_food then raise exception 'Food reward was lost, capped or duplicated';end if;
  for opening_id in select (value->>'id')::uuid from jsonb_array_elements(result->'openings') loop
   if (select food from public.bf_crate_openings where id=opening_id)<>row_record.food_amount then raise exception 'Stored food mismatch';end if;
  end loop;
  select sum(copies) into copies_before from public.cards where owner_id=uid;
  select count(*) into receipt_count from public.bf_crate_openings where user_id=uid;
  replay:=public.bf_open_crate_inventory(req,row_record.quantity,row_record.crate_key);
  if not coalesce((replay#>>'{change,already_applied}')::boolean,false) or replay->'openings'<>result->'openings' then raise exception 'Replay did not return the same rewards';end if;
  if (select sum(copies) from public.cards where owner_id=uid)<>copies_before
   or (select count(*) from public.bf_crate_openings where user_id=uid)<>receipt_count
   or (select food from public.bf_care_wallets where user_id=uid)<>food_before+expected_food
   or (select quantity from public.bf_crate_inventory where user_id=uid and crate_key=row_record.crate_key)<>inventory_before-row_record.quantity then
   raise exception 'Replay spent stock or granted extra rewards';
  end if;
  raise notice 'PASS: % x% gives % food per crate, uncapped and replay-safe.',row_record.crate_key,row_record.quantity,row_record.food_amount;
 end loop;
 -- Special Ranked crates have their own entitlement/opening route. Do not
 -- bypass it: validate receipt storage against every configured food endpoint,
 -- including Mythical+, without pretending it is ordinary saved inventory.
 for row_record in select key,food_min,food_max from public.bf_crate_types loop
  update public.bf_crate_openings set food=row_record.food_min where id=opening_id;
  update public.bf_crate_openings set food=row_record.food_max where id=opening_id;
 end loop;
 raise notice 'PASS: receipt accepts food endpoints for every configured crate, including special Ranked crates.';
 -- Validate both ends of the receipt constraint without changing a reward.
 for stock in select * from unnest(array[-1,100001]) loop
  begin
   update public.bf_crate_openings set food=stock where id=opening_id;
   raise exception 'Invalid food amount % was accepted',stock;
  exception when check_violation then
   get stacked diagnostics failing_constraint=constraint_name;
   if failing_constraint<>'bf_crate_openings_food_check' then raise;end if;
  end;
 end loop;
 raise notice 'PASS: invalid negative/above-admin-limit food still rejected.';
end $test$;
rollback;
