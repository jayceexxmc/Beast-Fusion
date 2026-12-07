begin;

-- Every account starts with two Care Den roster slots. The existing current
-- companion remains the pet used by shared activities and is seeded into slot 1.
alter table public.bf_care_active
 add column pet_slot_count integer not null default 2 check(pet_slot_count>=2);

create table public.bf_care_pet_slots(
 user_id uuid not null references auth.users on delete cascade,
 slot_number integer not null check(slot_number>=1),
 card_id uuid not null references public.bf_companions(card_id) on delete cascade,
 created_at timestamptz not null default clock_timestamp(),
 primary key(user_id,slot_number),
 unique(user_id,card_id)
);
create index bf_care_pet_slots_user_idx on public.bf_care_pet_slots(user_id,slot_number);
alter table public.bf_care_pet_slots enable row level security;
revoke all on public.bf_care_pet_slots from public,anon,authenticated;
grant select on public.bf_care_pet_slots to authenticated;
create policy care_pet_slots_own on public.bf_care_pet_slots
 for select to authenticated using(user_id=auth.uid());

create table public.bf_care_slot_receipts(
 user_id uuid not null references auth.users on delete cascade,
 request_id uuid not null,
 action text not null,
 slot_number integer,
 card_id uuid,
 event jsonb not null,
 created_at timestamptz not null default clock_timestamp(),
 primary key(user_id,request_id)
);
alter table public.bf_care_slot_receipts enable row level security;
revoke all on public.bf_care_slot_receipts from public,anon,authenticated;

insert into public.bf_care_pet_slots(user_id,slot_number,card_id)
 select user_id,1,card_id from public.bf_care_active where card_id is not null
 on conflict do nothing;

-- The original tick advances the selected activity pet. This wrapper also
-- advances every other assigned slot pet at the same rate and XP threshold.
alter function public.bf_care_tick() rename to bf_care_tick_before_pet_slots;
create function public.bf_care_tick() returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();selected uuid;p public.bf_companions;hours bigint;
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
end $$;

-- Extend the existing response without changing its established care,
-- rewards, cooldowns or breeding fields.
alter function public.bf_care_state() rename to bf_care_state_before_pet_slots;
create function public.bf_care_state() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();a public.bf_care_active;s jsonb;
begin
 s:=public.bf_care_state_before_pet_slots();
 select * into a from public.bf_care_active where user_id=uid;
 return s||jsonb_build_object(
  'pet_slot_count',coalesce(a.pet_slot_count,2),
  'pet_slots',coalesce((
   select jsonb_agg(jsonb_build_object(
    'slot_number',slots.slot_number,
    'card',to_jsonb(c)||jsonb_build_object(
      'name',coalesce(c.shared_name,c.name),'nickname',c.name,'pet_nickname',cp.nickname,
      'cosmetics',public.bf_card_cosmetics(c.id)),
    'progress',jsonb_build_object('level',cp.level,'xp',cp.xp,
      'needed',200+(cp.level-1)*50,'ready',cp.xp>=200+(cp.level-1)*50,
      'passive_per_hour',10))
    order by slots.slot_number)
   from public.bf_care_pet_slots slots
   join public.bf_companions cp on cp.card_id=slots.card_id and cp.user_id=uid
   join public.cards c on c.id=slots.card_id and c.owner_id=uid and c.copies>0
   where slots.user_id=uid
  ),'[]'::jsonb)
 );
end $$;

-- Slot-only actions are receipt-protected, owned-card validated and serialized
-- by the same profile/wallet/Care Den locks as existing progression actions.
create function public.bf_care_slot_action(p_action text,p_payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();req uuid:=(p_payload->>'request_id')::uuid;
 slot_no integer;target uuid;selected uuid;old_card uuid;active_row public.bf_care_active;
 wallet public.bf_wallets;pet public.bf_companions;creature public.cards;
 previous public.bf_care_slot_receipts;event jsonb;result jsonb;new_slots integer;
 legacy_event jsonb;do_assign boolean:=false;existing_slot boolean:=false;pet_name text;
begin
 if uid is null then raise exception 'Sign in required';end if;
 if p_action not in('buy_slot','assign_slot','activate_slot','claim_slot_level','select') then
  raise exception 'Unknown Care Den slot action';
 end if;
 if req is null then raise exception 'Request identity required';end if;
 if p_action in('assign_slot','select') then
  if coalesce(p_payload->>'card_id','')!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
   raise exception 'Choose an owned Care Den pet';
  end if;
  target:=(p_payload->>'card_id')::uuid;
 end if;
 if p_action='select' then slot_no:=1;
 else
  if p_action in('assign_slot','activate_slot','claim_slot_level') then
   if coalesce(p_payload->>'slot_number','')!~'^[0-9]{1,9}$' then raise exception 'Choose a valid Care Den slot';end if;
   slot_no:=(p_payload->>'slot_number')::integer;
  end if;
 end if;

 -- Match economy and Care Den's established lock order.
 perform 1 from public.profiles where id=uid for update;
 insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
 select * into wallet from public.bf_wallets where user_id=uid for update;
 perform public.bf_care_tick();
 select * into active_row from public.bf_care_active where user_id=uid for update;

 select * into previous from public.bf_care_slot_receipts
  where user_id=uid and request_id=req for update;
 if found then
  if previous.action is distinct from p_action
    or previous.slot_number is distinct from slot_no
    or (p_action in('assign_slot','select') and previous.card_id is distinct from target) then
   raise exception 'This request was already used for a different Care Den action';
  end if;
  return jsonb_build_object('state',public.bf_care_state(),'event',previous.event);
 end if;

 -- Requests that were committed by an older client remain safe to replay.
 if p_action='select' then
  select receipts.event into legacy_event from public.bf_care_receipts as receipts
   where receipts.user_id=uid and receipts.request_id=req;
  if found then
   result:=public.bf_care_action_before_pet_slots(p_action,p_payload);
   target:=(result#>>'{state,active,id}')::uuid;
   if target is not null and not exists(select 1 from public.bf_care_pet_slots where user_id=uid and card_id=target) then
    insert into public.bf_care_pet_slots(user_id,slot_number,card_id) values(uid,1,target)
     on conflict(user_id,slot_number) do update set card_id=excluded.card_id;
   end if;
   return jsonb_build_object('state',public.bf_care_state(),'event',result->'event');
  end if;
 end if;

 if p_action='buy_slot' then
  if wallet.balance<10000 then raise exception 'An extra Care Den slot costs 10,000 coins';end if;
  update public.bf_wallets set balance=balance-10000,updated_at=clock_timestamp()
   where user_id=uid and balance>=10000;
  if not found then raise exception 'An extra Care Den slot costs 10,000 coins';end if;
  update public.bf_care_active set pet_slot_count=pet_slot_count+1
   where user_id=uid and pet_slot_count<2147483647 returning pet_slot_count into new_slots;
  if not found then raise exception 'Maximum Care Den slots reached';end if;
  insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
   values(uid,'care:slot:'||req::text,'care',-10000,jsonb_build_object('pet_slot_count',new_slots));
  event:=jsonb_build_object('kind','slot_purchase','message','Care Den slot unlocked.','coins',-10000,'pet_slot_count',new_slots);
 elsif p_action in('assign_slot','select') then
  if slot_no<1 or slot_no>active_row.pet_slot_count then raise exception 'That Care Den slot is not unlocked';end if;
  select * into creature from public.cards where id=target and owner_id=uid and copies>0 and category in('Animal','Fusion') for update;
  if creature.id is null then raise exception 'Choose a card you own to assign to this slot';end if;
  pet_name:=coalesce(creature.shared_name,creature.name);
  do_assign:=p_action='assign_slot';
  if p_action='select' then
   select slot_number into new_slots from public.bf_care_pet_slots where user_id=uid and card_id=target;
   existing_slot:=found;
   if existing_slot then
    if active_row.exploration is not null and active_row.card_id is distinct from target then raise exception 'Finish this exploration before switching companions';end if;
    update public.bf_care_active set card_id=target where user_id=uid;
    event:=jsonb_build_object('kind','activate','message',pet_name||' is now active for Care Den activities.');
   else do_assign:=true;
   end if;
  end if;
  if do_assign then
   if exists(select 1 from public.bf_care_pet_slots where user_id=uid and card_id=target and slot_number<>slot_no) then
    raise exception 'That pet is already assigned to another slot';
   end if;
   select card_id into old_card from public.bf_care_pet_slots where user_id=uid and slot_number=slot_no for update;
   if active_row.exploration is not null
     and active_row.card_id is distinct from target
     and (slot_no=1 or active_row.card_id is not distinct from old_card or active_row.card_id is null) then
    raise exception 'Finish this exploration before switching companions';
   end if;
   insert into public.bf_companions(card_id,user_id) values(target,uid) on conflict(card_id) do nothing;
   select * into pet from public.bf_companions where card_id=target and user_id=uid for update;
   if pet.card_id is null then raise exception 'Choose a card you own to assign to this slot';end if;
   if not exists(select 1 from public.bf_care_pet_slots where user_id=uid and card_id=target) then
    update public.bf_companions set last_tick=clock_timestamp() where card_id=target and user_id=uid;
   end if;
   insert into public.bf_care_pet_slots(user_id,slot_number,card_id) values(uid,slot_no,target)
    on conflict(user_id,slot_number) do update set card_id=excluded.card_id;
   if slot_no=1 or active_row.card_id is null or active_row.card_id is not distinct from old_card then
    update public.bf_care_active set card_id=target where user_id=uid;
   end if;
   event:=jsonb_build_object('kind','slot_assignment','message',pet_name||' assigned to Care Den slot '||slot_no||'.','slot_number',slot_no,'card_id',target);
  end if;
 elsif p_action='activate_slot' then
  if slot_no<1 or slot_no>active_row.pet_slot_count then raise exception 'That Care Den slot is not unlocked';end if;
  select c.id,coalesce(c.shared_name,c.name) into target,pet_name
   from public.bf_care_pet_slots s join public.cards c on c.id=s.card_id
   where s.user_id=uid and s.slot_number=slot_no and c.owner_id=uid and c.copies>0;
  if target is null then raise exception 'Assign a pet to that slot first';end if;
  if active_row.exploration is not null and active_row.card_id is distinct from target then raise exception 'Finish this exploration before switching companions';end if;
  update public.bf_care_active set card_id=target where user_id=uid;
  event:=jsonb_build_object('kind','activate','message',pet_name||' is now active for Care Den activities.','slot_number',slot_no);
 elsif p_action='claim_slot_level' then
  if slot_no<1 or slot_no>active_row.pet_slot_count then raise exception 'That Care Den slot is not unlocked';end if;
  select card_id into target from public.bf_care_pet_slots where user_id=uid and slot_number=slot_no;
  if target is null then raise exception 'Assign a pet to that slot first';end if;
  selected:=active_row.card_id;
  if active_row.exploration is not null and selected is distinct from target then
   raise exception 'Finish this exploration before claiming a different pet level';
  end if;
  if selected is distinct from target then update public.bf_care_active set card_id=target where user_id=uid;end if;
  result:=public.bf_care_action_before_pet_slots('claim_level',p_payload);
  event:=result->'event';
  update public.bf_care_active set card_id=selected where user_id=uid;
 end if;

 insert into public.bf_care_slot_receipts(user_id,request_id,action,slot_number,card_id,event)
  values(uid,req,p_action,slot_no,target,event);
 return jsonb_build_object('state',public.bf_care_state(),'event',event);
end $$;

alter function public.bf_care_action(text,jsonb) rename to bf_care_action_before_pet_slots;
create function public.bf_care_action(p_action text,p_payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_action in('buy_slot','assign_slot','activate_slot','claim_slot_level','select') then
  return public.bf_care_slot_action(p_action,p_payload);
 end if;
 return public.bf_care_action_before_pet_slots(p_action,p_payload);
end $$;

revoke all on function public.bf_care_tick_before_pet_slots(),public.bf_care_tick(),
 public.bf_care_state_before_pet_slots(),public.bf_care_state(),
 public.bf_care_action_before_pet_slots(text,jsonb),public.bf_care_slot_action(text,jsonb),
 public.bf_care_action(text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_care_state(),public.bf_care_action(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
