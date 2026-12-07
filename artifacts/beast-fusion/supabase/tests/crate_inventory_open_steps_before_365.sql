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
 ids text[]:='{}'::text[];
 i integer;
 crate_card_count integer;
 recorded_rewards integer;
 cards_before integer;
begin
 insert into auth.users(id,email,raw_user_meta_data)
 values(u,'crate-steps-before-365@game.test','{"username":"CrateStepsBefore365"}');
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.bf_care_tick();
 select (public.bf_crate_config('wild')->>'card_count')::integer into crate_card_count;
 select coalesce(sum(copies),0)::integer into cards_before from public.cards where owner_id=u;
 insert into public.bf_crate_inventory(user_id,crate_key,quantity) values(u,'wild',10);

 for i in 1..10 loop
  reqs:=array_append(reqs,gen_random_uuid());
  result:=public.bf_open_crate_inventory_item(reqs[i],'wild',i=10);
  if jsonb_array_length(result->'openings')<>1 or result->'opening' is null then
   raise exception 'Crate step % did not return exactly one saved opening',i;
  end if;
  if i<10 and result->'state'<>'{}'::jsonb then
   raise exception 'Crate step % rebuilt the full economy state before the final step',i;
  end if;
  if i=10 and result#>>'{state,server_time}' is null then
   raise exception 'The final crate step did not return the refreshed economy state';
  end if;
  ids:=array_append(ids,result#>>'{opening,id}');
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

 -- A full replay is safe after a client interruption.
 for i in 1..10 loop
  result:=public.bf_open_crate_inventory_item(reqs[i],'wild',i=10);
  if not coalesce((result#>>'{change,already_applied}')::boolean,false)
   or result#>>'{opening,id}'<>ids[i] then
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
 raise notice 'PASS: ten resumable inventory steps, one final state refresh, exact rewards and idempotent replay.';
end $test$;
rollback;
