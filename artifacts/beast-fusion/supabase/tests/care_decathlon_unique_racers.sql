begin;

do $test$
declare
  player_ids uuid[]:=array[]::uuid[];
  pet_ids uuid[]:=array[]::uuid[];
  player_id uuid;
  pet_id uuid;
  v_event_id uuid;
  result_value jsonb;
  racer_count integer;
  distinct_pet_count integer;
  distinct_name_count integer;
  pet_number integer;
begin
  perform set_config('bf.weekend_skip_xp','true',true);

  -- Seed ten real pet slots with different card IDs, then verify the new field
  -- uses each pet once and replaces the requested player pet without a duplicate.
  for pet_number in 1..10 loop
    player_id:=gen_random_uuid();
    insert into auth.users(id,email,raw_user_meta_data)
    values(player_id,player_id::text||'@decathlon-unique.test',
      jsonb_build_object('username','DistinctDecathlon'||pet_number));
    perform set_config('request.jwt.claim.sub',player_id::text,true);
    perform public.initialize_profile();
    select id into pet_id
    from public.cards
    where owner_id=player_id and category='Animal'
    order by id
    limit 1;
    assert pet_id is not null, 'Every test player needs an Animal card';
    update public.cards set name='Race Pet '||pet_number where id=pet_id;
    perform public.bf_care_action('select',jsonb_build_object('card_id',pet_id,'request_id',gen_random_uuid()));
    update public.bf_companions
      set nickname='Race Pet '||pet_number
      where user_id=player_id and card_id=pet_id;
    player_ids:=array_append(player_ids,player_id);
    pet_ids:=array_append(pet_ids,pet_id);
  end loop;

  perform set_config('request.jwt.claim.sub',player_ids[1]::text,true);
  result_value:=public.bf_care_decathlon('join',jsonb_build_object('card_id',pet_ids[1]));
  v_event_id:=(result_value#>>'{event,id}')::uuid;
  assert v_event_id is not null, 'Joining should create a Decathlon race';
  select count(*),count(distinct coalesce(card_id,source_card_id))
  into racer_count,distinct_pet_count
  from public.bf_care_decathlon_racers
  where bf_care_decathlon_racers.event_id=v_event_id;
  assert racer_count=10, 'The player should compete in a ten-pet field';
  assert distinct_pet_count=10, 'Every racer must represent a different pet card';
  select count(distinct racer->>'name')
  into distinct_name_count
  from jsonb_array_elements(result_value#>'{event,racers}') racer;
  assert distinct_name_count=10, 'The visible field should not repeat a pet name';
  assert not exists(
    select 1 from jsonb_array_elements(result_value#>'{event,racers}') racer
    where racer->>'name' ~ ' · AI [0-9]+$'
  ), 'Generated racer names must not include an AI number';
  raise notice 'PASS: Decathlon fields contain ten distinct pets and show no generated AI numbers.';
end
$test$;

rollback;
