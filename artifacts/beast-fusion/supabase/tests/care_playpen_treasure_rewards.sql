begin;

do $test$
declare
  u uuid:=gen_random_uuid();
  c uuid;
  session_id uuid:=gen_random_uuid();
  pet_request uuid:=gen_random_uuid();
  ball_request uuid:=gen_random_uuid();
  clean_request uuid:=gen_random_uuid();
  helper_common_request uuid:=gen_random_uuid();
  helper_unique_request uuid:=gen_random_uuid();
  common_id uuid;
  unique_id uuid;
  result_value jsonb;
  retry_value jsonb;
  treasure_count integer;
begin
  assert public.bf_care_treasure_trip_chance('playpen_fetch',1)=5;
  assert public.bf_care_treasure_trip_chance('playpen_clean',1)=5;
  assert public.bf_care_treasure_trip_chance('playpen_pet',1)=1;

  insert into auth.users(id,email,raw_user_meta_data)
  values(u,u::text||'@playpen-treasure.test',jsonb_build_object('username','PlaypenTreasure'||left(u::text,8)));
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.initialize_profile();
  select id into c from public.cards where owner_id=u and category='Animal' order by id limit 1;
  assert c is not null,'The test player needs a starter animal';
  perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));

  update public.bf_treasure_catalog set active=false;
  insert into public.bf_treasure_catalog(name,rarity,image_path,sell_value,active)
  values('Playpen Standard Treasure QA','common','qa/playpen-standard.png',37,true)
  returning id into common_id;
  insert into public.bf_treasure_catalog(name,rarity,image_path,sell_value,active)
  values('Playpen Unique Treasure QA','one_of_one','qa/playpen-one-of-one.png',1000,true)
  returning id into unique_id;

  -- Fixed award-helper rolls prove that both standard and 1/1 receipt details
  -- carry the stored artwork and catalog sale value.
  result_value:=public.bf_care_treasure_award(
    u,helper_common_request,'playpen-helper-common','playpen_fetch',1,0,0,0.5
  );
  assert jsonb_array_length(result_value)=1;
  assert result_value->0->>'id'=common_id::text
    and result_value->0->>'sell_value'='37'
    and result_value->0->>'image_path'='qa/playpen-standard.png';

  result_value:=public.bf_care_treasure_award(
    u,helper_unique_request,'playpen-helper-one-of-one','playpen_pet',1,0.5,0,0
  );
  assert jsonb_array_length(result_value)=1;
  assert result_value->0->>'id'=unique_id::text
    and result_value->0->>'sell_value'='1000'
    and (result_value->0->>'is_one_of_one')::boolean;

  result_value:=public.bf_care_playpen_action('start',jsonb_build_object(
    'session_id',session_id,'card_id',c
  ));
  assert (result_value->>'session_active')::boolean,'The Playpen session should start';

  execute $ddl$
    create or replace function public.bf_random_int(p_limit integer)
    returns integer language sql volatile set search_path=public,pg_temp as $fixed_roll$
      select case when p_limit=4 then 1 when p_limit=100 then 99 else 0 end
    $fixed_roll$
  $ddl$;

  result_value:=public.bf_care_playpen_pet_tap(jsonb_build_object(
    'session_id',session_id,'request_id',pet_request
  ));
  assert jsonb_typeof(result_value->'treasures')='array';
  retry_value:=public.bf_care_playpen_pet_tap(jsonb_build_object(
    'session_id',session_id,'request_id',pet_request
  ));
  assert retry_value=result_value,'A pet-tap retry must return its original treasure result';
  assert exists(select 1 from public.bf_care_treasure_receipts
    where user_id=u and request_id=pet_request and exploration_id='playpen-pet:'||session_id::text);

  result_value:=public.bf_care_playpen_ball_catch(jsonb_build_object(
    'session_id',session_id,'request_id',ball_request
  ));
  assert result_value->>'outcome' in ('bonus','no_bonus')
    and jsonb_typeof(result_value->'treasures')='array',
    format('A successful fetch must include its treasure result: %s',result_value);
  assert exists(select 1 from public.bf_care_treasure_receipts
    where user_id=u and request_id=ball_request and exploration_id='playpen-fetch:'||session_id::text);

  result_value:=public.bf_care_action('clean',jsonb_build_object(
    'card_id',c,'request_id',clean_request,'playpen_session_id',session_id
  ));
  assert result_value->'event'->>'kind'='cleaning'
    and jsonb_typeof(result_value->'event'->'treasures')='array',
    format('A Playpen clean must include its treasure result: %s',result_value->'event');
  retry_value:=public.bf_care_action('clean',jsonb_build_object(
    'card_id',c,'request_id',clean_request,'playpen_session_id',session_id
  ));
  assert retry_value->'event'=result_value->'event',
    'A clean retry must return the original event and treasure result';
  select count(*) into treasure_count from public.bf_care_treasure_receipts
  where user_id=u and request_id=clean_request;
  assert treasure_count=1,'A clean retry must not create another treasure receipt';

  assert has_function_privilege('authenticated','public.bf_care_playpen_pet_tap(jsonb)','EXECUTE');
  assert not has_table_privilege('authenticated','public.bf_care_playpen_pet_receipts','SELECT');
  raise notice 'PASS: Playpen fetch, pet taps, cleaning, treasure values, 1/1 eligibility, and replay safety.';
end
$test$;

rollback;
