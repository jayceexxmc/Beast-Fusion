begin;

-- Hunger and injury belong to each assigned Care Den pet, not the account's
-- currently selected activity pet.
alter table public.bf_companions
 add column hunger smallint not null default 100 check(hunger between 0 and 100),
 add column hunger_updated_at timestamptz not null default clock_timestamp(),
 add column injured_until timestamptz,
 add column injury_reason text;

-- Main trip odds now include a five-percent injury outcome. Reward chances are
-- the marginal odds across every trip; the cosmetic roll remains conditional
-- on the trip not causing an injury.
create or replace function public.bf_exploration_rewards(p_minutes integer) returns jsonb
language plpgsql immutable set search_path=public,pg_temp as $$
declare extra integer;food_bonus integer;safe_trip numeric:=0.95;
begin
 if p_minutes is null or p_minutes not between 1 and 30 then
  raise exception 'Exploration duration must be 1 to 30 minutes';
 end if;
 extra:=p_minutes-1;
 food_bonus:=extra/3;
 return jsonb_build_object(
  'minutes',p_minutes,
  'coins',jsonb_build_object('chance',28*safe_trip,'min',10+2*extra,'max',40+4*extra),
  'food',jsonb_build_object('chance',24*safe_trip,'min',1+food_bonus,'max',4+2*food_bonus),
  'xp_gain',jsonb_build_object('chance',(34-extra)*safe_trip,'min',20+2*extra,'max',50+4*extra),
  'xp_loss',jsonb_build_object('chance',0,'min',0,'max',0),
  'card',jsonb_build_object('chance',(14+extra)*safe_trip,'amount',1),
  'injury',jsonb_build_object('chance',5,'recovery_hours',2,'heal_food',20),
  'cosmetic',jsonb_build_object(
    'chance',(25+3*extra)::numeric/2,
    'marginal_chance',((25+3*extra)::numeric/2)*safe_trip,
    'amount',1)
 );
end $$;
revoke all on function public.bf_exploration_rewards(integer) from public,anon;
grant execute on function public.bf_exploration_rewards(integer) to authenticated,service_role;

-- Preserve existing Care XP ticks and also apply whole elapsed hunger hours to
-- every assigned pet, carrying partial hours forward.
create or replace function public.bf_care_tick() returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
 uid uuid:=auth.uid();selected uuid;p public.bf_companions;hours bigint;
begin
 if uid is null then raise exception 'Sign in required';end if;
 perform public.bf_care_tick_before_pet_slots();
 select card_id into selected from public.bf_care_active where user_id=uid;
 for p in
  select cp.* from public.bf_care_pet_slots s join public.bf_companions cp on cp.card_id=s.card_id
   where s.user_id=uid and cp.user_id=uid and cp.card_id is distinct from selected
   order by s.slot_number for update of cp
 loop
  hours:=greatest(0,floor(extract(epoch from(clock_timestamp()-p.last_tick))/3600));
  if hours>0 then
   update public.bf_companions set
    xp=least(200+(level-1)*50,xp+least(hours,1000000)::integer*10),
    last_tick=last_tick+(hours*interval '1 hour')
   where card_id=p.card_id and user_id=uid;
  end if;
 end loop;
 for p in
  select cp.* from public.bf_care_pet_slots slots
   join public.bf_companions cp on cp.card_id=slots.card_id and cp.user_id=uid
   where slots.user_id=uid order by slots.slot_number for update of cp
 loop
  hours:=greatest(0,floor(extract(epoch from(clock_timestamp()-p.hunger_updated_at))/3600));
  if hours>0 then
   update public.bf_companions set
    hunger=greatest(0,p.hunger-least(hours,10)::integer*10),
    hunger_updated_at=case
     when p.hunger<=least(hours,10)::integer*10 then clock_timestamp()
     else p.hunger_updated_at+(hours*interval '1 hour')
    end
   where card_id=p.card_id and user_id=uid;
  end if;
 end loop;
 update public.bf_companions set injured_until=null,injury_reason=null
  where user_id=uid and injured_until<=clock_timestamp();
end $$;

-- Include current per-pet hunger and unexpired injury details in the state
-- response, while retaining the existing reward and roster fields.
do $patch$
declare body text;old_text text;new_text text;occurrences integer;
begin
 body:=pg_get_functiondef('public.bf_care_state()'::regprocedure);
 old_text:=$old$'exploration',slots.exploration)$old$;
 new_text:=$new$'exploration',slots.exploration,
      'hunger',cp.hunger,
      'injured_until',case when cp.injured_until>clock_timestamp() then cp.injured_until else null end,
      'injury_reason',case when cp.injured_until>clock_timestamp() then cp.injury_reason else null end)$new$;
 occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
 if occurrences<>1 then raise exception 'Unexpected Care Den pet-slot state shape';end if;
 execute replace(body,old_text,new_text);
end $patch$;

-- Feeding also restores hunger. Hunger remains capped at 100; the ordinary
-- feeding XP and level-claim limits remain unchanged.
do $patch$
declare body text;old_text text;new_text text;occurrences integer;
 start_pos integer;end_pos integer;end_marker text;
begin
 body:=pg_get_functiondef('public.bf_care_action_pre_activities(text,jsonb)'::regprocedure);
 old_text:='event jsonb;odds jsonb;delta integer:=0;n integer;minutes integer;roll integer;amount integer;account_xp integer;old_level integer;new_level integer;';
 new_text:=old_text||'injury_text text;injury_deadline timestamptz;';
 occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
 if occurrences<>1 then raise exception 'Unexpected Care Den activity declarations';end if;
 body:=replace(body,old_text,new_text);

 old_text:='update public.bf_care_wallets set food=food-n where user_id=uid;';
  new_text:=old_text||E'\n  update public.bf_companions set hunger=least(100,hunger+n*10) where user_id=uid and card_id=p.card_id;\n  if not found then raise exception ''Your companion record is unavailable'';end if;';
 occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
 if occurrences<>1 then raise exception 'Unexpected Care Den feed inventory update';end if;
 body:=replace(body,old_text,new_text);

 old_text:='if a.last_battle_at>clock_timestamp()-interval ''60 seconds'' then raise exception ''Rest for a minute between battles''; end if;';
  new_text:=$new$if exists(select 1 from public.bf_companions pets
     where pets.user_id=uid and pets.card_id=p.card_id and pets.injured_until>clock_timestamp()) then
    raise exception 'Your pet is injured. Wait for recovery or heal with 20 food before sparring';
   end if;
    if exists(select 1 from public.bf_companions pets
     where pets.user_id=uid and pets.card_id=p.card_id and pets.hunger<=20) then
    raise exception 'Your pet is too hungry to spar. Feed until hunger is above 20';
   end if;
   if a.last_battle_at>clock_timestamp()-interval '60 seconds' then raise exception 'Rest for a minute between battles'; end if;$new$;
 occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
 if occurrences<>1 then raise exception 'Unexpected Care Den spar cooldown';end if;
 body:=replace(body,old_text,new_text);

 -- Injury is a mutually exclusive 5% trip outcome. The other main rewards
 -- retain their prior relative weights and collectively occupy the other 95%.
 old_text:='    roll:=public.bf_random_int(100);';
 new_text:=$new$    roll:=public.bf_random_int(2000);
    if roll<100 then
     injury_text:=(array[
      'Your pet got injured by a bear trap.',
      'Your pet got sick on the journey.',
      'Your pet was ambushed but escaped with their life.',
      'A hidden thorn patch left your pet limping.',
      'A rockslide knocked your pet down on the trail.',
      'Your pet slipped on a wet ledge and hurt a paw.',
      'A startled wild animal struck before running off.',
      'Your pet pushed through a fallen branch and got hurt.',
      'A sudden storm sent your pet tumbling into the brush.'
     ])[public.bf_random_int(9)+1];
     injury_deadline:=clock_timestamp()+interval '2 hours';
      update public.bf_companions set injured_until=injury_deadline,injury_reason=injury_text
      where user_id=uid and card_id=p.card_id;
     if not found then raise exception 'The exploring pet is not assigned to a Care Den slot';end if;
     event:=jsonb_build_object('kind','injury','injury_reason',injury_text,'injured_until',injury_deadline,
      'message',injury_text||' No rewards this trip. Wait 2 hours or use 20 food to heal.');
    else
     roll:=roll-100;
     if roll<(odds#>>'{coins,chance}')::numeric*20 then
      amount:=public.bf_random_int((odds#>>'{coins,max}')::integer-(odds#>>'{coins,min}')::integer+1)+(odds#>>'{coins,min}')::integer;
      perform public.bf_credit_coins(uid,'care:'||(a.exploration->>'id'),'care',amount,jsonb_build_object('card_id',p.card_id));
      event:=jsonb_build_object('kind','coins','message','Your companion found a coin cache!','coins',amount);
     elsif roll<((odds#>>'{coins,chance}')::numeric+(odds#>>'{food,chance}')::numeric)*20 then
      amount:=public.bf_random_int((odds#>>'{food,max}')::integer-(odds#>>'{food,min}')::integer+1)+(odds#>>'{food,min}')::integer;
      update public.bf_care_wallets set food=food+amount where user_id=uid;
      event:=jsonb_build_object('kind','food','message','Your companion found fresh food.','food',amount);
     elsif roll<((odds#>>'{coins,chance}')::numeric+(odds#>>'{food,chance}')::numeric+(odds#>>'{xp_gain,chance}')::numeric)*20 then
      delta:=public.bf_random_int((odds#>>'{xp_gain,max}')::integer-(odds#>>'{xp_gain,min}')::integer+1)+(odds#>>'{xp_gain,min}')::integer;
      event:=jsonb_build_object('kind','xp','message','A helpful encounter taught your companion new skills.');
     else
      select * into t from public.bf_active_animal_catalog order by gen_random_uuid() limit 1;
      if t.id is null then raise exception 'Animal catalog unavailable'; end if;
      select * into c from public.cards where owner_id=uid and source_catalog_id=t.id for update;
      if c.id is null then
       insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
        values(uid,t.name,t.element,t.power,'Animal',t.rarity,t.id,t.species,t.art_seed,'Found while your companion was exploring.') returning * into c;
      else update public.cards set copies=copies+1 where id=c.id returning * into c; end if;
      event:=jsonb_build_object('kind','card','message','Your companion befriended a new animal!','new_card',to_jsonb(c));
     end if;
     event:=event||jsonb_build_object('cosmetic',public.bf_explore_cosmetic(uid,(a.exploration->>'id')::uuid));
     if event->'cosmetic'<>'null'::jsonb then event:=jsonb_set(event,'{message}',to_jsonb((event->>'message')||' You also found a '||(event->'cosmetic'->>'name')||' cosmetic!'));end if;
     account_xp:=minutes*5;
     select level into old_level from public.profiles where id=uid;
     update public.profiles
       set total_xp=total_xp+account_xp,
           level=public.level_for_xp(total_xp+account_xp)
       where id=uid returning level into new_level;
     if not found then raise exception 'Care exploration profile is unavailable';end if;
     delta:=delta+account_xp;
     event:=event||jsonb_build_object(
       'account_xp',account_xp,
       'level_before',old_level,
       'level_after',new_level,
       'message',(event->>'message')||' Guaranteed trip bonus: +'||account_xp||
         ' account XP and up to +'||account_xp||' Care XP.');
    end if;
    update public.bf_care_active set exploration=null where user_id=uid;$new$;

 start_pos:=position(old_text in body);
 end_marker:='    update public.bf_care_active set exploration=null where user_id=uid;';
 end_pos:=position(end_marker in body);
 occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
 if occurrences<>1 or end_pos<=start_pos then raise exception 'Unexpected Care Den exploration reward resolver';end if;
 body:=substring(body from 1 for start_pos-1)||new_text||substring(body from end_pos+length(end_marker));
 execute body;
end $patch$;

-- Gate every assigned-pet exploration at dispatch and charge its 10 hunger
-- immediately, so it cannot be bypassed by leaving a pet away.
do $patch$
declare body text;old_text text;new_text text;occurrences integer;
begin
 body:=pg_get_functiondef('public.bf_care_exploration_action(text,jsonb)'::regprocedure);
 old_text:=' active_row public.bf_care_active;slot_row public.bf_care_pet_slots;';
 new_text:=old_text||'pet_state public.bf_companions;';
 occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
 if occurrences<>1 then raise exception 'Unexpected Care Den exploration declarations';end if;
 body:=replace(body,old_text,new_text);

 old_text:=' target_exploration:=slot_row.exploration;';
 new_text:=$new$ select * into pet_state from public.bf_companions
  where user_id=uid and card_id=target for update;
 if pet_state.card_id is null then raise exception 'The exploring pet is unavailable';end if;
 target_exploration:=slot_row.exploration;$new$;
 occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
 if occurrences<>1 then raise exception 'Unexpected Care Den exploration pet lookup';end if;
 body:=replace(body,old_text,new_text);

 old_text:=$old$ if p_action='start_explore' and target_exploration is not null then
  raise exception 'This pet is already exploring';
 end if;$old$;
 new_text:=$new$ if p_action='start_explore' then
  if pet_state.injured_until>clock_timestamp() then
   raise exception 'Your pet is injured. Wait for recovery or heal with 20 food before exploring';
  end if;
  if pet_state.hunger<=20 then raise exception 'Your pet is too hungry to explore. Feed until hunger is above 20';end if;
  if target_exploration is not null then raise exception 'This pet is already exploring';end if;
 end if;$new$;
 occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
 if occurrences<>1 then raise exception 'Unexpected Care Den exploration start guard';end if;
 body:=replace(body,old_text,new_text);

 old_text:=$old$ update public.bf_care_pet_slots set exploration=target_exploration
  where user_id=uid and card_id=target;$old$;
 new_text:=old_text||E'\n if p_action=''start_explore'' then\n  update public.bf_companions set hunger=greatest(0,hunger-10) where user_id=uid and card_id=target;\n  if not found then raise exception ''The exploring pet is unavailable'';end if;\n end if;';
 occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
 if occurrences<>1 then raise exception 'Unexpected Care Den exploration slot update';end if;
 execute replace(body,old_text,new_text);
end $patch$;

-- The optional quick-heal is a recovery cost, not a normal XP meal. It
-- restores the pet to full hunger and clears the injury immediately.
create function public.bf_care_heal_action(p_payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
 uid uuid:=auth.uid();req uuid:=(p_payload->>'request_id')::uuid;target uuid;
 wallet public.bf_care_wallets;pet_row public.bf_companions;
 event jsonb;old_event jsonb;pet_name text;
begin
 if uid is null then raise exception 'Sign in required';end if;
 if req is null then raise exception 'Request identity required';end if;
 perform 1 from public.profiles where id=uid for update;
 insert into public.bf_care_wallets(user_id) values(uid) on conflict do nothing;
 select * into wallet from public.bf_care_wallets where user_id=uid for update;
 perform public.bf_care_tick();
 select receipts.event into old_event from public.bf_care_receipts receipts
  where receipts.user_id=uid and receipts.request_id=req;
 if found then return jsonb_build_object('state',public.bf_care_state(),'event',old_event);end if;

 if coalesce(p_payload->>'card_id','')='' then
  select card_id into target from public.bf_care_active where user_id=uid;
 else
  if (p_payload->>'card_id')!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
   raise exception 'Choose an assigned Care Den pet to heal';
  end if;
  target:=(p_payload->>'card_id')::uuid;
 end if;
 if target is null then raise exception 'Choose a Care Den pet to heal';end if;
 select cp.* into pet_row from public.bf_companions cp
  where cp.user_id=uid and cp.card_id=target
   and exists(select 1 from public.bf_care_pet_slots slots where slots.user_id=uid and slots.card_id=target)
  for update of cp;
 if pet_row.card_id is null then raise exception 'This pet is not assigned to an active Care Den slot';end if;
 if pet_row.injured_until is null or pet_row.injured_until<=clock_timestamp() then raise exception 'This pet is not injured';end if;
 if wallet.food<20 then raise exception 'Healing costs 20 food';end if;
 select coalesce(c.shared_name,c.name) into pet_name from public.cards c
  where c.id=target and c.owner_id=uid and c.copies>0;
 if pet_name is null then raise exception 'Choose a pet you still own';end if;

 update public.bf_care_wallets set food=food-20 where user_id=uid and food>=20;
 if not found then raise exception 'Healing costs 20 food';end if;
 update public.bf_companions set hunger=100,hunger_updated_at=clock_timestamp(),
  injured_until=null,injury_reason=null where user_id=uid and card_id=target;
 event:=jsonb_build_object('kind','heal','food',-20,
  'message',pet_name||' has recovered and is ready to explore or spar again.');
 insert into public.bf_care_receipts(user_id,request_id,event) values(uid,req,event);
 return jsonb_build_object('state',public.bf_care_state(),'event',event);
end $$;
revoke all on function public.bf_care_heal_action(jsonb) from public,anon,authenticated;

-- Extend the existing public action router without changing any other care
-- action paths or the established idempotent receipts.
create or replace function public.bf_care_action(p_action text,p_payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_action='heal' then return public.bf_care_heal_action(p_payload);end if;
 if p_action in('start_explore','tap','finish_explore') then
  return public.bf_care_exploration_action(p_action,p_payload);
 end if;
 if p_action in('buy_slot','assign_slot','activate_slot','claim_slot_level','select') then
  return public.bf_care_slot_action(p_action,p_payload);
 end if;
 return public.bf_care_action_before_pet_slots(p_action,p_payload);
end $$;
revoke all on function public.bf_care_action(text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_care_action(text,jsonb) to authenticated;

notify pgrst,'reload schema';
commit;
