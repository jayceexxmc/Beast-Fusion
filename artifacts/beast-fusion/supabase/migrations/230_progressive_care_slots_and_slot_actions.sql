begin;

do $migration$
declare
  definition text;
  anchor text;
begin
  definition := pg_get_functiondef('public.bf_care_slot_action(text,jsonb)'::regprocedure);

  if position('slot_cost bigint;' in definition) = 0 then
    if position('new_slots integer;' in definition) = 0 then
      raise exception 'Could not locate the Care Den slot-purchase declaration';
    end if;
    definition := replace(definition, 'new_slots integer;', 'new_slots integer;slot_cost bigint;');
  end if;

  if position('slot_cost:=greatest(active_row.pet_slot_count-1,1)::bigint*10000;' in definition) = 0 then
    anchor := 'if p_action=''buy_slot'' then';
    if position(anchor in definition) = 0 then
      raise exception 'Could not locate the Care Den slot-purchase branch';
    end if;
    definition := replace(definition, anchor, anchor || $slot_cost$
  slot_cost:=greatest(active_row.pet_slot_count-1,1)::bigint*10000;
$slot_cost$);
  end if;

  definition := replace(definition,
    $old$if wallet.balance<10000 then raise exception 'An extra Care Den slot costs 10,000 coins';end if;$old$,
    $new$if wallet.balance<slot_cost then raise exception 'The next Care Den slot costs % coins',slot_cost;end if;$new$);
  definition := replace(definition, 'balance=balance-10000', 'balance=balance-slot_cost');
  definition := replace(definition, 'balance>=10000', 'balance>=slot_cost');
  definition := replace(definition,
    $old$if not found then raise exception 'An extra Care Den slot costs 10,000 coins';end if;$old$,
    $new$if not found then raise exception 'The next Care Den slot costs % coins',slot_cost;end if;$new$);
  definition := replace(definition,
    $old$values(uid,'care:slot:'||req::text,'care',-10000,jsonb_build_object('pet_slot_count',new_slots));$old$,
    $new$values(uid,'care:slot:'||req::text,'care',-slot_cost,jsonb_build_object('pet_slot_count',new_slots,'slot_cost',slot_cost));$new$);
  definition := replace(definition,
    $old$event:=jsonb_build_object('kind','slot_purchase','message','Care Den slot unlocked.','coins',-10000,'pet_slot_count',new_slots);$old$,
    $new$event:=jsonb_build_object('kind','slot_purchase','message','Care Den slot unlocked for '||slot_cost||' coins.','coins',-slot_cost,'slot_cost',slot_cost,'pet_slot_count',new_slots);$new$);

  if position('balance=balance-slot_cost' in definition) = 0
     or position('''slot_cost'',slot_cost' in definition) = 0 then
    raise exception 'Care Den slot price update did not match the expected function definition';
  end if;
  execute definition;

  definition := pg_get_functiondef('public.bf_care_action_before_pet_slots(text,jsonb)'::regprocedure);
  if position('if p_action=''clean'' and p_payload ? ''card_id''' in definition) = 0 then
    anchor := 'select * into a from public.bf_care_active where user_id=uid;';
    if position(anchor in definition) = 0 then
      raise exception 'Could not locate the Care Den cleaning pet selection';
    end if;
    definition := replace(definition, anchor, anchor || $clean_pet$
 if p_action='clean' and p_payload ? 'card_id' then
  if coalesce(p_payload->>'card_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
   raise exception 'Choose a valid assigned Care Den pet';
  end if;
  if not exists(
   select 1 from public.bf_care_pet_slots s
   join public.cards owned on owned.id=s.card_id
   where s.user_id=uid and s.card_id=(p_payload->>'card_id')::uuid
    and owned.owner_id=uid and owned.copies>0 and owned.category in('Animal','Fusion')
  ) then raise exception 'Choose a pet assigned to one of your Care Den slots';end if;
  a.card_id:=(p_payload->>'card_id')::uuid;
 end if;
$clean_pet$);
  end if;
  execute definition;

  definition := pg_get_functiondef('public.bf_care_action_pre_activities(text,jsonb)'::regprocedure);
  if position('if p_action=''battle'' and p_payload ? ''card_id''' in definition) = 0 then
    anchor := 'select * into a from public.bf_care_active where user_id=uid for update;';
    if position(anchor in definition) = 0 then
      raise exception 'Could not locate the Care Den sparring pet selection';
    end if;
    definition := replace(definition, anchor, anchor || $spar_pet$
 if p_action='battle' and p_payload ? 'card_id' then
  if coalesce(p_payload->>'card_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
   raise exception 'Choose a valid assigned Care Den pet';
  end if;
  if not exists(
   select 1 from public.bf_care_pet_slots s
   join public.cards owned on owned.id=s.card_id
   where s.user_id=uid and s.card_id=(p_payload->>'card_id')::uuid
    and owned.owner_id=uid and owned.copies>0 and owned.category in('Animal','Fusion')
  ) then raise exception 'Choose a pet assigned to one of your Care Den slots';end if;
  a.card_id:=(p_payload->>'card_id')::uuid;
 end if;
$spar_pet$);
  end if;
  execute definition;
end
$migration$;

select pg_notify('pgrst','reload schema');
commit;
