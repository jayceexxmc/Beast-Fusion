begin;

create or replace function public.bf_care_remove_slot_action(p_payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  req uuid:=(p_payload->>'request_id')::uuid;
  slot_no integer;
  removed_card uuid;
  next_card uuid;
  next_exploration jsonb;
  active_row public.bf_care_active;
  previous public.bf_care_slot_receipts;
  event_value jsonb;
begin
  if uid is null then raise exception 'Sign in required';end if;
  if req is null then raise exception 'Request identity required';end if;
  if coalesce(p_payload->>'slot_number','')!~'^[0-9]{1,9}$' then
    raise exception 'Choose a valid Care Den slot';
  end if;
  slot_no:=(p_payload->>'slot_number')::integer;

  -- Keep the same serialization order as the existing Care Den slot actions.
  perform 1 from public.profiles where id=uid for update;
  insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
  perform 1 from public.bf_wallets where user_id=uid for update;
  perform public.bf_care_tick();
  select * into active_row from public.bf_care_active where user_id=uid for update;

  select * into previous from public.bf_care_slot_receipts
    where user_id=uid and request_id=req for update;
  if found then
    if previous.action is distinct from 'remove_slot'
      or previous.slot_number is distinct from slot_no then
      raise exception 'This request was already used for a different Care Den action';
    end if;
    return jsonb_build_object('state',public.bf_care_state(),'event',previous.event);
  end if;

  if slot_no<1 or slot_no>active_row.pet_slot_count then
    raise exception 'That Care Den slot is not unlocked';
  end if;
  select card_id into removed_card from public.bf_care_pet_slots
    where user_id=uid and slot_number=slot_no for update;
  if removed_card is null then raise exception 'That Care Den slot is already empty';end if;
  if exists(select 1 from public.bf_care_pet_slots
      where user_id=uid and slot_number=slot_no and exploration is not null) then
    raise exception 'Bring this pet home before removing it from its Care Den slot';
  end if;

  delete from public.bf_care_pet_slots where user_id=uid and slot_number=slot_no;

  if active_row.card_id is not distinct from removed_card then
    select card_id,exploration into next_card,next_exploration
      from public.bf_care_pet_slots
      where user_id=uid order by slot_number limit 1;
    update public.bf_care_active
      set card_id=next_card,exploration=next_exploration
      where user_id=uid;
  end if;

  event_value:=jsonb_build_object(
    'kind','slot_removal',
    'message',case when active_row.card_id is distinct from removed_card
      then 'Pet removed from the Care Den slot. It remains in your collection.'
      when next_card is null
      then 'Pet removed from the Care Den. Choose a pet for activities.'
      else 'Pet removed from the Care Den slot. Another assigned pet is now active.'
    end,
    'slot_number',slot_no,
    'card_id',removed_card,
    'active_card_id',case when active_row.card_id is distinct from removed_card then active_row.card_id else next_card end
  );
  insert into public.bf_care_slot_receipts(user_id,request_id,action,slot_number,card_id,event)
    values(uid,req,'remove_slot',slot_no,removed_card,event_value);
  return jsonb_build_object('state',public.bf_care_state(),'event',event_value);
end
$$;

revoke all on function public.bf_care_remove_slot_action(jsonb) from public,anon,authenticated;

do $migration$
declare
  definition text;
  anchor text:='begin'||chr(10)||'  if uid is not null and p_action in(''feed'',''feed_slot'',''clean'',''battle'') then';
  replacement text;
begin
  definition:=pg_get_functiondef('public.bf_care_action(text,jsonb)'::regprocedure);
  if position('public.bf_care_remove_slot_action(p_payload)' in definition)=0 then
    if position(anchor in definition)=0 then
      raise exception 'Could not locate the current Care Den action wrapper';
    end if;
    replacement:='begin'||chr(10)||
      '  if p_action=''remove_slot'' then return public.bf_care_remove_slot_action(p_payload); end if;'||chr(10)||
      '  if uid is not null and p_action in(''feed'',''feed_slot'',''clean'',''battle'') then';
    definition:=replace(definition,anchor,replacement);
  end if;
  execute definition;
end
$migration$;

revoke all on function public.bf_care_action(text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_care_action(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
