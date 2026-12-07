\set ON_ERROR_STOP on
begin;
do $test$
declare
  config jsonb;
  odds jsonb;
  v_user_id uuid:=gen_random_uuid();
  v_card_id uuid;
  result jsonb;
  v_task_id uuid;
  v_stamp timestamptz;
  tier text;
  required_level integer;
  expected_min integer;
  expected_max integer;
  failed boolean;
begin
  assert public.bf_exploration_max_duration(1)=10;
  assert public.bf_exploration_max_duration(10)=30;
  assert public.bf_exploration_max_duration(30)=60;
  assert public.bf_exploration_max_duration(40)=120;
  assert public.bf_exploration_max_duration(50)=180;
  assert public.bf_exploration_max_duration(60)=240;
  assert public.bf_exploration_max_duration(70)=300;
  assert public.bf_exploration_max_duration(80)=360;
  assert public.bf_exploration_max_duration(90)=420;
  assert public.bf_exploration_max_duration(100)=480;
  assert public.bf_exploration_max_duration(150)=480;

  for tier,required_level,expected_min,expected_max in
    select * from (values
      ('short',1,1,10),('long',10,10,30),('deep',30,30,60),
      ('level_40',40,60,120),('level_50',50,120,180),
      ('level_60',60,180,240),('level_70',70,240,300),
      ('level_80',80,300,360),('level_90',90,360,420),
      ('level_100',100,420,480)
    ) as thresholds(tier,required_level,expected_min,expected_max)
  loop
    config:=public.bf_exploration_trip_config(required_level,tier);
    assert (config->>'min')::integer=expected_min;
    assert (config->>'max')::integer=expected_max;
    if tier='level_40' then
      failed:=false;
      begin
        perform public.bf_exploration_trip_config(39,tier);
      exception when others then failed:=true;
      end;
      assert failed;
    end if;
  end loop;
  assert public.bf_exploration_rewards(480)->>'minutes'='480';
  assert (public.bf_exploration_rewards(480)#>>'{card,chance}')::integer=5;
  assert jsonb_array_length(public.bf_exploration_reward_tiers(30))=9;
  assert jsonb_array_length(public.bf_exploration_reward_tiers(40))=12;
  assert jsonb_array_length(public.bf_exploration_reward_tiers(100))=30;
  assert (public.bf_exploration_trip_rewards(480,'level_100')#>>'{card,amount}')::integer=3;
  assert (public.bf_care_activity_odds()#>>'{breeding,mythic_food_required}')::integer=200;
  assert public.bf_breeding_food_bonus('mythical')=0;
  assert public.bf_care_activity_odds()->'breeding'->'mythic_reward_rarity_odds'='[]'::jsonb;
  assert position('food_required <= 200' in (
    select pg_get_constraintdef(oid) from pg_constraint
    where conrelid='public.bf_care_breeding'::regclass
      and conname='bf_care_breeding_food_required_check'
  ))>0;

  -- Exercise the real path: a level-100 pet can start the maximum duration,
  -- and Mythic breeding spends exactly 200 food before duplicating that card.
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user_id,v_user_id::text||'@care-upgrade.test','{"username":"CareUpgradeQA"}');
  perform set_config('request.jwt.claim.sub',v_user_id::text,true);
  perform public.initialize_profile();
  select id into v_card_id from public.cards
    where owner_id=v_user_id and category='Animal' order by id limit 1;
  assert v_card_id is not null;
  update public.cards set rarity='mythical' where id=v_card_id;
  perform public.bf_care_action('assign_slot',jsonb_build_object(
    'slot_number',1,'card_id',v_card_id,'request_id',gen_random_uuid()));
  update public.bf_companions
    set level=100,xp=0,hunger=100,last_tick=clock_timestamp()
    where user_id=v_user_id and card_id=v_card_id;
  create or replace function public.bf_random_int(p_limit integer)
  returns integer language sql volatile as $random$ select case when p_limit=100 then 0 else p_limit-1 end $random$;

  result:=public.bf_care_action('start_explore',jsonb_build_object(
    'card_id',v_card_id,'tier','level_100','request_id',gen_random_uuid()));
  assert (result#>>'{state,exploration,minutes}')::integer between 420 and 480;
  assert result#>>'{state,exploration,tier}'='level_100';
  assert (result#>>'{state,exploration,required_taps}')::integer=
    20*(result#>>'{state,exploration,minutes}')::integer;

  update public.bf_care_active set exploration=null where user_id=v_user_id;
  update public.bf_care_pet_slots set exploration=null
    where user_id=v_user_id and card_id=v_card_id;
  update public.bf_care_wallets set food=200 where user_id=v_user_id;
  result:=public.bf_care_action('prepare_breed',jsonb_build_object('request_id',gen_random_uuid()));
  v_task_id:=(result#>>'{state,breeding,id}')::uuid;
  assert (result#>>'{state,breeding,food_required}')::integer=200;
  assert (result#>>'{state,activity_odds,breeding,mythic_food_required}')::integer=200;
  result:=public.bf_care_action('start_breed',jsonb_build_object(
    'task_id',v_task_id,'request_id',gen_random_uuid()));
  assert (result#>>'{state,food}')::integer=0;
  v_stamp:=clock_timestamp()-interval '6 hours 1 second';
  update public.bf_care_breeding
    set started_at=v_stamp,ends_at=v_stamp+interval '6 hours'
    where user_id=v_user_id;
  result:=public.bf_care_action('claim_breed',jsonb_build_object(
    'task_id',v_task_id,'request_id',gen_random_uuid()));
  assert result#>>'{event,kind}'='breeding';
  assert (result#>>'{event,duplicates}')::integer=98;
  assert result#>>'{event,card,id}'=v_card_id::text;
  assert result->'event'->'random_cards' is null;
  assert (result#>>'{event,variant_tokens}')::integer=200;
  assert (select copies=99 from public.cards where id=v_card_id);
  assert (public.bf_reward_odds()#>>'{exploration_duration,level_100_max}')::integer=480;
  raise notice 'PASS: Mythic breeding costs 200 food, duplicates the selected Mythic up to the copy cap, and exploration unlocks through the 480-minute level-100 tier.';
end
$test$;
rollback;
