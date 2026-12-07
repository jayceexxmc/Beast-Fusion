begin;

-- Store each trip on its assigned pet. Keep bf_care_active.exploration as a
-- shadow of the selected pet so existing Care Den activities retain their
-- established "this pet is away" checks.
alter table public.bf_care_pet_slots
 add column if not exists exploration jsonb;

update public.bf_care_pet_slots slots
 set exploration=active.exploration
 from public.bf_care_active active
 where active.user_id=slots.user_id
  and active.card_id=slots.card_id
  and active.exploration is not null
  and slots.exploration is null;

create or replace function public.bf_care_state() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();a public.bf_care_active;s jsonb;
begin
 s:=public.bf_care_state_before_pet_slots();
 select * into a from public.bf_care_active where user_id=uid;
 return s||jsonb_build_object(
  'exploration',(select slots.exploration from public.bf_care_pet_slots slots
    where slots.user_id=uid and slots.card_id=a.card_id),
  'pet_slot_count',coalesce(a.pet_slot_count,2),
  'pet_slots',coalesce((
   select jsonb_agg(jsonb_build_object(
    'slot_number',slots.slot_number,
    'card',to_jsonb(c)||jsonb_build_object(
      'name',coalesce(c.shared_name,c.name),'nickname',c.name,'pet_nickname',cp.nickname,
      'cosmetics',public.bf_card_cosmetics(c.id)),
    'progress',jsonb_build_object('level',cp.level,'xp',cp.xp,
      'needed',200+(cp.level-1)*50,'ready',cp.xp>=200+(cp.level-1)*50,
      'passive_per_hour',10),
    'exploration',slots.exploration)
    order by slots.slot_number)
   from public.bf_care_pet_slots slots
   join public.bf_companions cp on cp.card_id=slots.card_id and cp.user_id=uid
   join public.cards c on c.id=slots.card_id and c.owner_id=uid and c.copies>0
   where slots.user_id=uid
  ),'[]'::jsonb)
 );
end $$;

-- Run the existing server-authoritative exploration/reward logic against the
-- requested assigned pet, then synchronize its task back to that roster slot.
-- The activity pet selected by the player is restored before returning.
create function public.bf_care_exploration_action(p_action text,p_payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();req uuid:=(p_payload->>'request_id')::uuid;
 active_row public.bf_care_active;slot_row public.bf_care_pet_slots;
 target uuid;selected_exploration jsonb;target_exploration jsonb;
 old_event jsonb;result jsonb;event jsonb;card_owner uuid;task_value text;
begin
 if uid is null then raise exception 'Sign in required';end if;
 if p_action not in('start_explore','tap','finish_explore') then
  raise exception 'Unknown exploration action';
 end if;
 if req is null then raise exception 'Request identity required';end if;

 perform 1 from public.profiles where id=uid for update;
 perform public.bf_care_tick();
 select * into active_row from public.bf_care_active where user_id=uid for update;
 if active_row.user_id is null or active_row.card_id is null then
  raise exception 'Choose an active companion first';
 end if;
 select receipts.event into old_event from public.bf_care_receipts receipts
  where receipts.user_id=uid and receipts.request_id=req;
 if found then return jsonb_build_object('state',public.bf_care_state(),'event',old_event);end if;

 if p_action='start_explore' then
  if coalesce(p_payload->>'card_id','')='' then target:=active_row.card_id;
  else
   if (p_payload->>'card_id')!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Choose an assigned Care Den pet';
   end if;
   target:=(p_payload->>'card_id')::uuid;
  end if;
  select * into slot_row from public.bf_care_pet_slots slots
   where slots.user_id=uid and slots.card_id=target for update;
 else
  task_value:=coalesce(p_payload->>'task_id','');
  select * into slot_row from public.bf_care_pet_slots slots
   where slots.user_id=uid and slots.exploration->>'id'=task_value for update;
  target:=slot_row.card_id;
 end if;
 if slot_row.card_id is null then raise exception 'This pet is not assigned to an active Care Den slot';end if;
 select owner_id into card_owner from public.cards where id=target and copies>0 and category in('Animal','Fusion');
 if card_owner is distinct from uid then raise exception 'Choose a pet you still own';end if;
 target_exploration:=slot_row.exploration;
 select slots.exploration into selected_exploration from public.bf_care_pet_slots slots
  where slots.user_id=uid and slots.card_id=active_row.card_id;

 if p_action='start_explore' and target_exploration is not null then
  raise exception 'This pet is already exploring';
 end if;
 if p_action<>'start_explore' and (target_exploration is null or target_exploration->>'id'<>task_value) then
  raise exception 'This exploration is no longer active';
 end if;

 update public.bf_care_active set card_id=target,exploration=target_exploration where user_id=uid;
 result:=public.bf_care_action_before_pet_slots(p_action,p_payload);
 event:=result->'event';
 select active.exploration into target_exploration from public.bf_care_active active where active.user_id=uid;
 update public.bf_care_pet_slots set exploration=target_exploration
  where user_id=uid and card_id=target;
 if active_row.card_id=target then selected_exploration:=target_exploration;end if;
 update public.bf_care_active set card_id=active_row.card_id,exploration=selected_exploration where user_id=uid;
 return jsonb_build_object('state',public.bf_care_state(),'event',event);
end $$;

revoke all on function public.bf_care_exploration_action(text,jsonb) from public,anon,authenticated;

-- A pet can be selected while another pet is away. A pet itself cannot be
-- replaced until its own exploration is claimed.
do $patch$
declare body text;old_text text;new_text text;occurrences integer;pattern text;
begin
 body:=pg_get_functiondef('public.bf_care_slot_action(text,jsonb)'::regprocedure);
 old_text:='if active_row.exploration is not null and active_row.card_id is distinct from target then raise exception ''Finish this exploration before switching companions'';end if;';
 occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
 if occurrences<>2 then raise exception 'Unexpected Care Den activation guards';end if;
 body:=replace(body,old_text,'');

 old_text:=$old$if active_row.exploration is not null
      and active_row.card_id is distinct from target
      and (slot_no=1 or active_row.card_id is not distinct from old_card or active_row.card_id is null) then
     raise exception 'Finish this exploration before switching companions';
    end if;$old$;
 pattern:=$regex$if active_row\.exploration is not null\s+and active_row\.card_id is distinct from target\s+and \(slot_no=1 or active_row\.card_id is not distinct from old_card or active_row\.card_id is null\) then\s+raise exception 'Finish this exploration before switching companions';\s+end if;$regex$;
 select count(*) into occurrences from regexp_matches(body,pattern,'g');
 if occurrences<>1 then raise exception 'Unexpected Care Den slot replacement guard';end if;
 new_text:=$new$if old_card is not null and exists(
      select 1 from public.bf_care_pet_slots slots
       where slots.user_id=uid and slots.card_id=old_card and slots.exploration is not null
    ) then raise exception 'Bring this pet home before replacing its slot';end if;$new$;
 body:=regexp_replace(body,pattern,new_text,'');

 pattern:=$regex$if active_row\.exploration is not null\s+and selected is distinct from target then\s+raise exception 'Finish this exploration before claiming a different pet level';\s+end if;$regex$;
 select count(*) into occurrences from regexp_matches(body,pattern,'g');
 if occurrences<>1 then raise exception 'Unexpected Care Den level-claim guard';end if;
 body:=regexp_replace(body,pattern,'');

 old_text:='update public.bf_care_active set card_id=target where user_id=uid;';
 new_text:='update public.bf_care_active set card_id=target,exploration=(select slots.exploration from public.bf_care_pet_slots slots where slots.user_id=uid and slots.card_id=target) where user_id=uid;';
 occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
 if occurrences<3 then raise exception 'Unexpected Care Den activation updates';end if;
 body:=replace(body,old_text,new_text);

 old_text:='update public.bf_care_active set card_id=selected where user_id=uid;';
 new_text:='update public.bf_care_active set card_id=selected,exploration=(select slots.exploration from public.bf_care_pet_slots slots where slots.user_id=uid and slots.card_id=selected) where user_id=uid;';
 occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
 if occurrences<>1 then raise exception 'Unexpected Care Den level-claim restoration';end if;
 body:=replace(body,old_text,new_text);
 execute body;
end $patch$;

create or replace function public.bf_care_action(p_action text,p_payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_action in('start_explore','tap','finish_explore') then
  return public.bf_care_exploration_action(p_action,p_payload);
 end if;
 if p_action in('buy_slot','assign_slot','activate_slot','claim_slot_level','select') then
  return public.bf_care_slot_action(p_action,p_payload);
 end if;
 return public.bf_care_action_before_pet_slots(p_action,p_payload);
end $$;

revoke all on function public.bf_care_state(),public.bf_care_action(text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_care_state(),public.bf_care_action(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
