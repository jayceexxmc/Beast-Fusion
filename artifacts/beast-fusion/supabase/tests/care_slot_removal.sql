\set ON_ERROR_STOP on
begin;
do $test$
declare
  uid uuid:=gen_random_uuid();
  first_card uuid;
  second_card uuid;
  request_id uuid;
  result jsonb;
  replay jsonb;
  failed boolean;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(uid,uid::text||'@care-remove.test',jsonb_build_object('username','CareRemove'||left(uid::text,8)));
  perform set_config('request.jwt.claim.sub',uid::text,true);
  perform public.initialize_profile();
  select id into first_card from public.cards where owner_id=uid and category='Animal' order by id limit 1;
  select id into second_card from public.cards where owner_id=uid and category='Animal' and id<>first_card order by id limit 1;
  assert first_card is not null and second_card is not null;

  perform public.bf_care_action('assign_slot',jsonb_build_object('slot_number',1,'card_id',first_card,'request_id',gen_random_uuid()));
  perform public.bf_care_action('assign_slot',jsonb_build_object('slot_number',2,'card_id',second_card,'request_id',gen_random_uuid()));

  -- Removing a non-active pet leaves the active pet unchanged and retains the card.
  result:=public.bf_care_action('remove_slot',jsonb_build_object('slot_number',2,'request_id',gen_random_uuid()));
  assert result#>>'{state,active,id}'=first_card::text;
  assert jsonb_array_length(result#>'{state,pet_slots}')=1;
  assert exists(select 1 from public.cards where id=second_card and owner_id=uid and copies>0);

  -- Reassign the second slot, then remove the active pet; the remaining pet becomes active.
  perform public.bf_care_action('assign_slot',jsonb_build_object('slot_number',2,'card_id',second_card,'request_id',gen_random_uuid()));
  request_id:=gen_random_uuid();
  result:=public.bf_care_action('remove_slot',jsonb_build_object('slot_number',1,'request_id',request_id));
  assert result#>>'{state,active,id}'=second_card::text;
  assert jsonb_array_length(result#>'{state,pet_slots}')=1;
  replay:=public.bf_care_action('remove_slot',jsonb_build_object('slot_number',1,'request_id',request_id));
  assert replay->'event'=result->'event';

  -- An exploring pet cannot be removed because that would discard its trip.
  update public.bf_care_pet_slots set exploration=jsonb_build_object('id',gen_random_uuid())
    where user_id=uid and slot_number=2;
  failed:=false;
  begin
    perform public.bf_care_action('remove_slot',jsonb_build_object('slot_number',2,'request_id',gen_random_uuid()));
  exception when others then failed:=true;
  end;
  assert failed and exists(select 1 from public.bf_care_pet_slots where user_id=uid and slot_number=2);
  update public.bf_care_pet_slots set exploration=null where user_id=uid and slot_number=2;

  -- Removing the final roster pet clears the active selection without deleting ownership.
  result:=public.bf_care_action('remove_slot',jsonb_build_object('slot_number',2,'request_id',gen_random_uuid()));
  assert result#>>'{state,active,id}' is null;
  assert jsonb_array_length(result#>'{state,pet_slots}')=0;
  assert exists(select 1 from public.cards where id=second_card and owner_id=uid and copies>0);
  raise notice 'PASS: slot removal preserves ownership, selects a remaining pet, blocks active trips, and clears an empty roster safely.';
end
$test$;
rollback;
