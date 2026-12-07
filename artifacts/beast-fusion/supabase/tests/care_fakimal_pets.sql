begin;

do $test$
declare
  player_id uuid:=gen_random_uuid();
  pet_id uuid;
  v_fakimal_catalog_id uuid;
  v_ability_id text;
  session_id uuid:=gen_random_uuid();
  result_value jsonb;
  state_value jsonb;
  exploration_id text;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(player_id,player_id::text||'@care-fakimal.test',
    jsonb_build_object('username','CareFakimal'||left(player_id::text,8)));
  perform set_config('request.jwt.claim.sub',player_id::text,true);
  perform public.initialize_profile();

  select id into pet_id
  from public.cards
  where owner_id=player_id and category='Animal'
  order by id limit 1;
  assert pet_id is not null,'The test account needs a starter card';

  select ability.id into v_ability_id
  from public.bf_complex_ability_catalog ability
  where not ability.fakimal_only
    and not exists(
      select 1 from public.bf_fakimal_catalog used
      where used.complex_ability_id=ability.id
    )
  order by ability.sort_order
  limit 1;
  assert v_ability_id is not null,'The local fixture needs an unused Fakimal ability';
  insert into public.bf_fakimal_catalog(
    name,element,power,rarity,complex_ability_id,image_path,created_by,create_request
  )
  values(
    'Care Test Fakimal '||left(player_id::text,8),'Air',5,'common',v_ability_id,
    'catalog/care-fakimal.webp',player_id,gen_random_uuid()
  )
  returning id into v_fakimal_catalog_id;
  update public.cards
  set category='Fakimal',source_catalog_id=null,fakimal_catalog_id=v_fakimal_catalog_id,
      image_path=null,shared_image_path='catalog/care-fakimal.webp'
  where id=pet_id;

  result_value:=public.bf_care_action('assign_slot',jsonb_build_object(
    'slot_number',1,'card_id',pet_id,'request_id',gen_random_uuid()
  ));
  assert result_value#>>'{state,active,id}'=pet_id::text,
    'An owned Fakimal must be assignable as the active Care Den pet';
  assert result_value#>>'{state,pet_slots,0,card,category}'='Fakimal',
    'Care state must preserve the Fakimal category';

  update public.bf_care_wallets set food=5 where user_id=player_id;
  result_value:=public.bf_care_action('feed_slot',jsonb_build_object(
    'card_id',pet_id,'quantity',1,'request_id',gen_random_uuid()
  ));
  assert result_value#>>'{state,pet_slots,0,card,id}'=pet_id::text,
    'Fakimals must remain valid targets for pet care actions';

  result_value:=public.bf_care_decathlon('state',jsonb_build_object('card_id',pet_id));
  assert result_value#>>'{server_time}' is not null,
    'Fakimals must be accepted by the Decathlon pet-state path';
  result_value:=public.bf_care_playpen_training('state',jsonb_build_object('card_id',pet_id));
  assert result_value->>'card_id'=pet_id::text,
    'Fakimals must be accepted by Playpen training';

  result_value:=public.bf_care_playpen_action('start',jsonb_build_object(
    'session_id',session_id,'card_id',pet_id
  ));
  assert (result_value->>'session_active')::boolean,
    'Fakimals must be accepted into the Playpen';
  result_value:=public.bf_care_playpen_action('heartbeat',jsonb_build_object('session_id',session_id));
  assert (result_value->>'session_active')::boolean,
    'Fakimal Playpen sessions must remain active through settlement';
  result_value:=public.bf_care_playpen_action('stop',jsonb_build_object('session_id',session_id));
  assert not (result_value->>'session_active')::boolean,
    'Fakimal Playpen sessions must be stoppable';

  result_value:=public.bf_care_action('start_explore',jsonb_build_object(
    'card_id',pet_id,'request_id',gen_random_uuid()
  ));
  exploration_id:=result_value#>>'{state,exploration,id}';
  assert exploration_id is not null,'Fakimals must be allowed to start Care Den exploration';

  raise notice 'PASS: Fakimals can be assigned, fed, trained, entered in the Playpen and Decathlon, and sent exploring.';
end
$test$;

rollback;
