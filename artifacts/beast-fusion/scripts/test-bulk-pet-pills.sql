begin;
set local statement_timeout='20s';
set local lock_timeout='3s';
do $$
declare uid uuid:=gen_random_uuid();card uuid;request uuid:=gen_random_uuid();legacy uuid:=gen_random_uuid();r jsonb;q integer;
begin
  insert into auth.users(id,email,raw_user_meta_data) values(uid,uid::text||'@example.test',jsonb_build_object('username','PillQA'||left(uid::text,8)));
  perform set_config('request.jwt.claim.sub',uid::text,true);
  perform public.initialize_profile();
  select id into card from public.cards where owner_id=uid and category='Animal' limit 1;
  perform public.bf_care_action('select',jsonb_build_object('card_id',card,'request_id',gen_random_uuid()));
  update public.bf_companions set level=50,xp=250 where card_id=card;
  update public.bf_care_wallets set pet_pills=10 where user_id=uid;
  r:=public.bf_pet_pills_use(card,3,request);
  if (r->>'level')::integer<>53 or (r->>'xp')::integer<>250 or (r->>'pet_pills')::integer<>7 then raise exception 'Batch did not apply correct level/XP/inventory';end if;
  r:=public.bf_pet_pills_use(card,3,request);
  if not (r->>'already_applied')::boolean or (select pet_pills from public.bf_care_wallets where user_id=uid)<>7 then raise exception 'Retry spent twice';end if;
  begin
    perform public.bf_pet_pills_use(card,2,request);raise exception 'Changed retry quantity accepted';
  exception when raise_exception then if sqlerrm<>'Pill retry must use the same pet and quantity' then raise;end if;end;
  begin
    perform public.bf_pet_pills_use(card,8,gen_random_uuid());raise exception 'Overspend accepted';
  exception when raise_exception then if sqlerrm<>'Not enough Pet Pills available' then raise;end if;end;
  if (select level from public.bf_companions where card_id=card)<>53 or (select pet_pills from public.bf_care_wallets where user_id=uid)<>7 then raise exception 'Rejected batch partially applied';end if;
  foreach q in array array[-1,0,100001,null::integer] loop
    begin
      perform public.bf_pet_pills_use(card,q,gen_random_uuid());raise exception 'Invalid quantity accepted';
    exception when raise_exception then if sqlerrm<>'Choose a whole quantity between 1 and 100000' then raise;end if;end;
  end loop;
  begin
    perform public.bf_pet_pills_use(gen_random_uuid(),1,gen_random_uuid());raise exception 'Unowned pet accepted';
  exception when raise_exception then if sqlerrm<>'Choose an owned Care Den pet' then raise;end if;end;
  r:=public.bf_pet_pill_use(card,legacy);
  if (r->>'level')::integer<>54 or (r->>'pet_pills')::integer<>6 then raise exception 'Legacy API broke';end if;
  r:=public.bf_pet_pills_use(card,1,legacy);
  if not (r->>'already_applied')::boolean then raise exception 'Legacy retry spent twice';end if;
  legacy:=gen_random_uuid();
  insert into public.bf_pet_pill_receipts values(uid,legacy,card,jsonb_build_object('level',54,'xp',250,'pet_pills',6));
  r:=public.bf_pet_pills_use(card,1,legacy);
  if not (r->>'already_applied')::boolean then raise exception 'Historical receipt incompatible';end if;
  update public.bf_companions set level=99998 where card_id=card;
  update public.bf_care_wallets set pet_pills=5 where user_id=uid;
  begin
    perform public.bf_pet_pills_use(card,3,gen_random_uuid());raise exception 'Level overflow accepted';
  exception when raise_exception then if sqlerrm<>'This quantity would exceed the pet level limit' then raise;end if;end;
  r:=public.bf_pet_pills_use(card,2,gen_random_uuid());
  if (r->>'level')::integer<>100000 or (r->>'pet_pills')::integer<>3 or (r->>'xp')::integer<>250 then raise exception 'Level cap batch failed';end if;
  update public.bf_care_wallets set pet_pills=0 where user_id=uid;
  r:=public.bf_pet_pills_use(card,3,request);
  if not (r->>'already_applied')::boolean or (select pet_pills from public.bf_care_wallets where user_id=uid)<>0 then raise exception 'Receipt retry with empty wallet failed';end if;
  if has_function_privilege('anon','public.bf_pet_pills_use(uuid,integer,uuid)','execute') then raise exception 'Anonymous bulk use exposed';end if;
end $$;
rollback;
select 'Bulk Pet Pills: inventory, XP preservation, atomic rejection, retries, ownership, quantity and level bounds, legacy API/receipts passed; fixtures rolled back.' as result;
