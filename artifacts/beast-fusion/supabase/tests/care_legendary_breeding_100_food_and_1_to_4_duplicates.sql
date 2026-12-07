\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user_id uuid:=gen_random_uuid();
  v_card_id uuid;
  v_initial_copies integer;
  v_task_id uuid;
  v_stamp timestamptz;
  result jsonb;
begin
  assert (public.bf_care_activity_odds()#>>'{breeding,legendary_food_required}')::integer=100;
  assert (public.bf_care_activity_odds()#>>'{breeding,legendary_duplicate_min}')::integer=1;
  assert (public.bf_care_activity_odds()#>>'{breeding,legendary_duplicate_max}')::integer=4;
  assert (public.bf_care_activity_odds()#>>'{breeding,rarity_food_bonus,legendary}')::integer=0;
  assert position('food_required <= 500' in (
    select pg_get_constraintdef(oid) from pg_constraint
    where conrelid='public.bf_care_breeding'::regclass
      and conname='bf_care_breeding_food_required_check'
  ))>0;

  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user_id,v_user_id::text||'@care-legendary.test','{"username":"CareLegendaryQA"}');
  perform set_config('request.jwt.claim.sub',v_user_id::text,true);
  perform public.initialize_profile();
  -- Keep this breeding test independent of starter-loadout setup details.
  perform public.seed_starter_cards(v_user_id);
  assert (public.bf_reward_odds()#>>'{care_activities,breeding,legendary_food_required}')::integer=100;
  select id,copies into v_card_id,v_initial_copies from public.cards
    where owner_id=v_user_id and category='Animal' order by id limit 1;
  assert v_card_id is not null, 'Legendary breeding fixture has no Animal card';
  assert v_initial_copies>0, format('Legendary breeding fixture copies=%s',v_initial_copies);
  update public.cards set rarity='legendary' where id=v_card_id;
  perform public.bf_care_action('assign_slot',jsonb_build_object(
    'slot_number',1,'card_id',v_card_id,'request_id',gen_random_uuid()));

  -- Make the four-copy result deterministic and make each separate token roll fail.
  create or replace function public.bf_random_int(p_limit integer)
  returns integer language sql volatile as $random$
    select case when p_limit=4 then 3 else p_limit-1 end
  $random$;
  update public.bf_care_wallets set food=1000 where user_id=v_user_id;

  result:=public.bf_care_action('prepare_breed',jsonb_build_object('request_id',gen_random_uuid()));
  v_task_id:=(result#>>'{state,breeding,id}')::uuid;
  assert (result#>>'{state,breeding,food_required}')::integer=100,
    format('Prepared Legendary food requirement: %s',result#>'{state,breeding}');
  assert (result#>>'{state,activity_odds,breeding,legendary_food_required}')::integer=100,
    format('Published Legendary food requirement: %s',result#>'{state,activity_odds,breeding}');
  result:=public.bf_care_action('start_breed',jsonb_build_object(
    'task_id',v_task_id,'request_id',gen_random_uuid()));
  assert (result#>>'{state,food}')::integer=900,format('Food after first start: %s',result#>'{state}');
  v_stamp:=clock_timestamp()-interval '6 hours 1 second';
  update public.bf_care_breeding
    set started_at=v_stamp,ends_at=v_stamp+interval '6 hours'
    where user_id=v_user_id;
  result:=public.bf_care_action('claim_breed',jsonb_build_object(
    'task_id',v_task_id,'request_id',gen_random_uuid()));
  assert (result#>>'{event,duplicates}')::integer=4,format('Expected four duplicates, event=%s',result->'event');
  assert result#>>'{event,card,id}'=v_card_id::text,format('Breeding returned a different card: %s',result->'event');
  assert (result#>>'{event,variant_tokens}')::integer=0,format('Unexpected first-breed token reward: %s',result->'event');
  assert (select copies=v_initial_copies+4 from public.cards where id=v_card_id),
    format('Expected copies=%s actual=%s',v_initial_copies+4,(select copies from public.cards where id=v_card_id));

  -- Repeat with the minimum roll to verify the inclusive one-copy bound.
  create or replace function public.bf_random_int(p_limit integer)
  returns integer language sql volatile as $random$
    select case when p_limit=4 then 0 else p_limit-1 end
  $random$;
  result:=public.bf_care_action('prepare_breed',jsonb_build_object('request_id',gen_random_uuid()));
  v_task_id:=(result#>>'{state,breeding,id}')::uuid;
  assert (result#>>'{state,breeding,food_required}')::integer=100,
    format('Second prepared Legendary food requirement: %s',result#>'{state,breeding}');
  result:=public.bf_care_action('start_breed',jsonb_build_object(
    'task_id',v_task_id,'request_id',gen_random_uuid()));
  assert (result#>>'{state,food}')::integer=800,format('Food after second start: %s',result#>'{state}');
  v_stamp:=clock_timestamp()-interval '6 hours 1 second';
  update public.bf_care_breeding
    set started_at=v_stamp,ends_at=v_stamp+interval '6 hours'
    where user_id=v_user_id;
  result:=public.bf_care_action('claim_breed',jsonb_build_object(
    'task_id',v_task_id,'request_id',gen_random_uuid()));
  assert (result#>>'{event,duplicates}')::integer=1,format('Expected one duplicate, event=%s',result->'event');
  assert (result#>>'{event,variant_tokens}')::integer=0,format('Unexpected second-breed token reward: %s',result->'event');
  assert (select copies=v_initial_copies+5 from public.cards where id=v_card_id),
    format('Expected copies=%s actual=%s',v_initial_copies+5,(select copies from public.cards where id=v_card_id));

  raise notice 'PASS: Legendary breeding costs exactly 100 food and awards a uniformly random 1–4 duplicates of the same Legendary; token rolls remain separate.';
end
$test$;
rollback;
