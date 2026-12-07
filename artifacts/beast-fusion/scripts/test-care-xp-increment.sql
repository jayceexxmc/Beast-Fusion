begin;
set local statement_timeout='30s';
set local lock_timeout='3s';
do $$
declare
  uid uuid:=gen_random_uuid();card uuid;other_card uuid;state jsonb;result jsonb;
  pet_level integer;pet_xp integer;notice_count integer;
begin
  if public.bf_care_xp_needed(1)<>200 or public.bf_care_xp_needed(2)<>220
    or public.bf_care_xp_needed(3)<>240 or public.bf_care_xp_needed(10)<>380
    or public.bf_care_xp_needed(50)<>1180 or public.bf_care_xp_needed(100000)<>2000180
  then raise exception 'Wrong pet XP curve';end if;
  insert into auth.users(id,email,raw_user_meta_data)
    values(uid,uid::text||'@example.test',jsonb_build_object('username','CareXp'||left(uid::text,8)));
  perform set_config('request.jwt.claim.sub',uid::text,true);
  perform public.initialize_profile();
  select id into card from public.cards where owner_id=uid and category='Animal' order by id limit 1;
  select id into other_card from public.cards where owner_id=uid and category='Animal' and id<>card order by id limit 1;
  perform public.bf_care_action('select',jsonb_build_object('card_id',card,'request_id',gen_random_uuid()));
  update public.bf_care_wallets set food=100,pet_pills=5 where user_id=uid;

  update public.bf_companions set level=1,xp=190,last_tick=clock_timestamp()-interval '1 hour 1 minute' where card_id=card;
  insert into public.bf_companions(card_id,user_id,level,xp,last_tick)
    values(other_card,uid,3,235,clock_timestamp()-interval '1 hour 1 minute')
    on conflict(card_id) do update set level=3,xp=235,last_tick=excluded.last_tick;
  insert into public.bf_care_pet_slots(user_id,slot_number,card_id) values(uid,2,other_card)
    on conflict(user_id,slot_number) do update set card_id=excluded.card_id;
  perform public.bf_care_tick();
  if (select xp from public.bf_companions where card_id=card)<>200
    or (select xp from public.bf_companions where card_id=other_card)<>240
  then raise exception 'Selected or secondary passive XP cap is wrong';end if;
  state:=public.bf_care_state();
  if (state#>>'{progress,needed}')::integer<>200 or not (state#>>'{progress,ready}')::boolean
  then raise exception 'Active pet progress uses the wrong requirement';end if;
  if not exists(select 1 from jsonb_array_elements(state->'pet_slots') slot
    where slot#>>'{card,id}'=other_card::text and (slot#>>'{progress,needed}')::integer=240)
  then raise exception 'Secondary slot progress uses the wrong requirement';end if;

  update public.bf_companions set level=2,xp=219 where card_id=card;
  begin
    perform public.bf_care_action('claim_level',jsonb_build_object('level',2,'request_id',gen_random_uuid()));
    raise exception 'Premature level claim accepted';
  exception when raise_exception then if sqlerrm<>'More card XP is required' then raise;end if;end;
  update public.bf_companions set xp=0 where card_id=card;
  result:=public.bf_care_action('feed',jsonb_build_object('quantity','max','request_id',gen_random_uuid()));
  select level,xp into pet_level,pet_xp from public.bf_companions where card_id=card;
  if pet_level<>2 or pet_xp<>220 or (select food from public.bf_care_wallets where user_id=uid)<>90
  then raise exception 'Feed Max did not use the new threshold and bundle bonus';end if;
  result:=public.bf_care_action('claim_level',jsonb_build_object('level',2,'request_id',gen_random_uuid()));
  state:=public.bf_care_state();
  if (state#>>'{progress,level}')::integer<>3 or (state#>>'{progress,needed}')::integer<>240
  then raise exception 'Manual claim did not advance to the next requirement';end if;
  update public.bf_companions set xp=239 where card_id=card;
  select count(*) into notice_count from public.bf_care_level_notifications where user_id=uid and card_id=card and level=3;
  if notice_count<>0 then raise exception 'Ready notification arrived too early';end if;
  update public.bf_companions set xp=240 where card_id=card;
  if not exists(select 1 from public.bf_care_level_notifications where user_id=uid and card_id=card and level=3)
  then raise exception 'Ready notification did not use the new requirement';end if;

  -- Pets already above the new requirement keep their accumulated XP.
  update public.bf_companions set level=10,xp=600,last_tick=clock_timestamp()-interval '1 hour 1 minute' where card_id=card;
  perform public.bf_care_tick();
  if (select xp from public.bf_companions where card_id=card)<>600 then raise exception 'Passive tick discarded existing XP';end if;
  perform public.bf_care_action('clean',jsonb_build_object('request_id',gen_random_uuid()));
  if (select xp from public.bf_companions where card_id=card)<>600 then raise exception 'Cleaning discarded existing XP';end if;
  result:=public.bf_care_action('battle',jsonb_build_object('request_id',gen_random_uuid()));
  select xp into pet_xp from public.bf_companions where card_id=card;
  if pet_xp not in (590,600) then raise exception 'Spar unexpectedly clamped existing XP';end if;
  result:=public.bf_pet_pills_use(card,2,gen_random_uuid());
  if (result->>'level')::integer<>12 or (result->>'xp')::integer<>pet_xp
    or public.bf_care_xp_needed(12)<>420 then raise exception 'Pet Pills no longer preserve XP under the new curve';end if;
end $$;
rollback;
select 'Care Den XP curve passed: base/increments, active and secondary pets, passive caps, Feed Max bonus, claims, ready notices, existing XP preservation, spars, cleaning and bulk pills; fixtures rolled back.' as result;
