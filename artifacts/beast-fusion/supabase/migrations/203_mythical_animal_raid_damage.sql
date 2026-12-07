-- Mythical Animals deal 50% extra damage, after elemental boosts.
-- Preserve completed strikes and start existing assignments' bonus at rollout.
begin;

create or replace function public.bf_raid_damage(p_base bigint,p_pet jsonb)
returns bigint language sql immutable set search_path=public,pg_temp as $$
 select floor(p_base::numeric*case
  when p_pet->>'category'='Animal' and lower(coalesce(p_pet->>'rarity','')) in ('mythical','mythic') then 1.5
  else 1 end)::bigint
$$;
revoke all on function public.bf_raid_damage(bigint,jsonb) from public,anon;
grant execute on function public.bf_raid_damage(bigint,jsonb) to authenticated,service_role;

do $patch$
declare body text;old_text text;
begin
 body:=pg_get_functiondef('public.bf_raid_pet(uuid,uuid,text)'::regprocedure);
 if position('public.bf_raid_damage(' in body)=0 then
  old_text:=$old$'rate',level_num*case when p_boost=any(els) then 2 else 1 end$old$;
  if position(old_text in body)=0 then raise exception 'Unexpected raid pet definition';end if;
  body:=replace(body,old_text,$new$'rarity',c.rarity,
  'damage_multiplier',case when c.category='Animal' and lower(c.rarity) in ('mythical','mythic') then 1.5 else 1 end,
  'rate',public.bf_raid_damage(level_num*case when p_boost=any(els) then 2 else 1 end,
   jsonb_build_object('category',c.category,'rarity',c.rarity))$new$);
  execute body;
 end if;
 body:=pg_get_functiondef('public.bf_room_raid_advance()'::regprocedure);
 if position('public.bf_raid_damage(' in body)=0 then
  old_text:=$old$amount:=(manual+automatic)::bigint*(m.historical_pet->>'level')::integer*power(2,boost_count)::bigint;$old$;
  if position(old_text in body)=0 then raise exception 'Unexpected room raid damage definition';end if;
  body:=replace(body,old_text,$new$amount:=public.bf_raid_damage(
     (manual+automatic)::bigint*(m.historical_pet->>'level')::integer*power(2,boost_count)::bigint,m.historical_pet);$new$);
  execute body;
 end if;
end $patch$;

-- Rarity/category edits must create new snapshots, just like level/element edits.
drop trigger if exists raid_element_change on public.cards;
create trigger raid_element_change after update of element,secondary_element,tertiary_element,rarity,category
 on public.cards for each row execute function public.bf_raid_rate_changed();
drop trigger if exists room_raid_pet_elements on public.cards;
create trigger room_raid_pet_elements after update of element,secondary_element,tertiary_element,rarity,category
 on public.cards for each row execute function public.bf_room_raid_rate_changed();

do $cutover$
declare entry record;pet_snapshot jsonb;stamp timestamptz:=clock_timestamp();
begin
 -- Append, never rewrite old rate history: unprocessed past hours retain old damage.
 for entry in
  select p.event_id,p.user_id,p.card_id,e.boosted_element from public.bf_raid_participants p
  join public.bf_raid_events e on e.id=p.event_id
  join public.cards c on c.id=p.card_id and c.owner_id=p.user_id and c.copies>0
  join public.bf_companions cp on cp.card_id=c.id and cp.user_id=p.user_id and cp.level between 2 and 100000
  where e.status='published' and e.ends_at>stamp and c.category='Animal'
   and lower(c.rarity) in ('mythical','mythic') and coalesce((p.pet->>'damage_multiplier')::numeric,1)<>1.5
  for update of p
 loop
  pet_snapshot:=public.bf_raid_pet(entry.card_id,entry.user_id,entry.boosted_element);
  update public.bf_raid_participants p set pet=pet_snapshot
   where p.event_id=entry.event_id and p.user_id=entry.user_id;
  insert into public.bf_raid_rates(event_id,user_id,effective_at,pet) values(entry.event_id,entry.user_id,stamp,pet_snapshot);
 end loop;
 for entry in
  select m.room_id,m.user_id,m.card_id from public.bf_room_raid_members m
  join public.bf_room_raids r on r.id=m.room_id
  join public.cards c on c.id=m.card_id and c.owner_id=m.user_id and c.copies>0
  join public.bf_companions cp on cp.card_id=c.id and cp.user_id=m.user_id and cp.level between 2 and 100000
  where r.status='active' and m.status='active' and m.reserved and c.category='Animal'
   and lower(c.rarity) in ('mythical','mythic') and coalesce((m.pet->>'damage_multiplier')::numeric,1)<>1.5
  for update of m
 loop
  pet_snapshot:=public.bf_room_raid_pet(entry.card_id,entry.user_id);
  update public.bf_room_raid_members m set pet=pet_snapshot where m.room_id=entry.room_id and m.user_id=entry.user_id;
  insert into public.bf_room_raid_rates(room_id,user_id,effective_at,pet,active) values(entry.room_id,entry.user_id,stamp,pet_snapshot,true);
 end loop;
end $cutover$;

notify pgrst,'reload schema';
commit;
