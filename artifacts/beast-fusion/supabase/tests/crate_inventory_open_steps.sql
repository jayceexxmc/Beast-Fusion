\set ON_ERROR_STOP on
begin;
do $$ begin
 if current_database()<>'beast_fusion_test' then raise exception 'Disposable database required'; end if;
end $$;

do $test$
declare
 u uuid:=gen_random_uuid();
 reqs uuid[]:='{}'::uuid[];
 result jsonb;
 opening_id text;
 ids text[]:='{}'::text[];
 i integer;
  crate_card_count integer;
  recorded_rewards integer;
 cards_before integer;
begin
 insert into auth.users(id,email,raw_user_meta_data)
 values(u,'crate-steps@game.test','{"username":"CrateStepsTester"}');
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.bf_care_tick();
  select (public.bf_crate_config('wild')->>'card_count')::integer into crate_card_count;
 select coalesce(sum(copies),0)::integer into cards_before from public.cards where owner_id=u;
 insert into public.bf_crate_inventory(user_id,crate_key,quantity) values(u,'wild',10);

  for i in 1..10 loop
   reqs:=array_append(reqs,gen_random_uuid());
  end loop;

  -- Simulate interruption after four committed crate steps.
  for i in 1..4 loop
   result:=public.bf_open_crate_inventory_item(reqs[i],'wild',false);
  if jsonb_array_length(result->'openings')<>1 or result->'opening' is null then
   raise exception 'Crate step % did not return exactly one saved opening',i;
  end if;
   if result->'state'<>'{}'::jsonb then
    raise exception 'Crate step % rebuilt the full economy state',i;
  end if;
   if (result#>>'{quick_state,crate_stock}')::integer<>10-i
    or (result#>>'{quick_state,balance}')::integer<>(select balance from public.bf_wallets where user_id=u)
    or (result#>>'{quick_state,fusion_cells}')::integer<>(select fusion_cells from public.bf_care_wallets where user_id=u)
    or result#>>'{quick_state,server_time}' is null
    or coalesce((result#>>'{change,already_applied}')::boolean,true) then
    raise exception 'Crate step % did not return a current lightweight state and a new receipt',i;
  end if;
  ids:=array_append(ids,result#>>'{opening,id}');
 end loop;

  if (select quantity from public.bf_crate_inventory where user_id=u and crate_key='wild')<>6
   or (select count(*) from public.bf_crate_openings where user_id=u)<>4 then
   raise exception 'Partial crate batch did not stop after four committed openings';
  end if;

  -- Resuming the same IDs replays the four saved receipts and opens only the remaining six.
  for i in 1..10 loop
   result:=public.bf_open_crate_inventory_item(reqs[i],'wild',false);
   if result->'state'<>'{}'::jsonb
    or (result#>>'{quick_state,crate_stock}')::integer<>(case when i<=4 then 6 else 10-i end)
    or (result#>>'{quick_state,balance}')::integer<>(select balance from public.bf_wallets where user_id=u)
    or (result#>>'{quick_state,fusion_cells}')::integer<>(select fusion_cells from public.bf_care_wallets where user_id=u) then
    raise exception 'Resumed crate step % did not return the lightweight current state',i;
   end if;
   if i<=4 then
    if not coalesce((result#>>'{change,already_applied}')::boolean,false)
     or result#>>'{opening,id}'<>ids[i] then
     raise exception 'Replay of partial crate step % was not idempotent',i;
    end if;
   else
    if coalesce((result#>>'{change,already_applied}')::boolean,true) then
     raise exception 'Unopened crate step % was incorrectly treated as already applied',i;
    end if;
    ids:=array_append(ids,result#>>'{opening,id}');
   end if;
  end loop;

  -- The persisted card array already includes any bonus copy; the separate
  -- bonus_copy_card_id column is metadata, not another awarded copy.
  select coalesce(sum(jsonb_array_length(cards)),0)
    into recorded_rewards
    from public.bf_crate_openings where user_id=u;

  if (select quantity from public.bf_crate_inventory where user_id=u and crate_key='wild')<>0
  or (select count(*) from public.bf_crate_inventory_opens where user_id=u)<>10
  or (select count(*) from public.bf_crate_openings where user_id=u)<>10
   or (select coalesce(sum(copies),0)::integer from public.cards where owner_id=u)<>cards_before+recorded_rewards then
   raise exception 'Ten-step crate result mismatch: remaining %, step receipts %, crate rewards %, copies before %, copies after %, expected copies %, cards per crate %',
    (select quantity from public.bf_crate_inventory where user_id=u and crate_key='wild'),
    (select count(*) from public.bf_crate_inventory_opens where user_id=u),
    (select count(*) from public.bf_crate_openings where user_id=u),
    cards_before,
    (select coalesce(sum(copies),0)::integer from public.cards where owner_id=u),
    cards_before+recorded_rewards,
    crate_card_count;
 end if;

  -- Replaying the completed batch is also safe.
 for i in 1..10 loop
   result:=public.bf_open_crate_inventory_item(reqs[i],'wild',false);
  if not coalesce((result#>>'{change,already_applied}')::boolean,false)
    or result#>>'{opening,id}'<>ids[i]
    or result->'state'<>'{}'::jsonb
    or (result#>>'{quick_state,crate_stock}')::integer<>0 then
   raise exception 'Replay of crate step % was not idempotent',i;
  end if;
 end loop;
 if (select quantity from public.bf_crate_inventory where user_id=u and crate_key='wild')<>0
  or (select count(*) from public.bf_crate_openings where user_id=u)<>10 then
  raise exception 'Replaying the ten-step opening duplicated rewards or crate consumption';
 end if;
 if has_function_privilege('anon','public.bf_open_crate_inventory_item(uuid,text,boolean)','execute')
  or not has_function_privilege('authenticated','public.bf_open_crate_inventory_item(uuid,text,boolean)','execute') then
  raise exception 'Inventory opening step permissions are incorrect';
 end if;
  raise notice 'PASS: partial batch recovery, lightweight state, exact rewards, and idempotent replay.';
end $test$;
rollback;
