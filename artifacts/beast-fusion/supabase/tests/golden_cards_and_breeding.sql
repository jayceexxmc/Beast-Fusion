\set ON_ERROR_STOP on
begin;

-- Deterministic pulls and payout rolls; transaction rollback restores the
-- production random helper and removes every fixture.
create or replace function public.bf_is_double_reward_weekend(p_at timestamptz default clock_timestamp())
returns boolean language sql immutable as $weekend$
  select true
$weekend$;

create or replace function public.bf_random_int(p_limit integer)
returns integer language plpgsql volatile as $random$
begin
  if p_limit=10000 then return coalesce(nullif(current_setting('test.golden_roll',true),''),'9999')::integer; end if;
  if p_limit=100 then return coalesce(nullif(current_setting('test.golden_coin_roll',true),''),'0')::integer; end if;
  return greatest(0,p_limit-1);
end
$random$;

do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_regular public.cards;
  v_golden public.cards;
  v_fusion public.cards;
  v_parents uuid[];
  v_elements text[];
  v_task uuid;
  v_start jsonb;
  v_claim jsonb;
  v_claim_request uuid:=gen_random_uuid();
  v_stamp timestamptz;
  v_regular_copies integer;
  food integer;
begin
  perform set_config('test.golden_roll','9999',true);
  perform set_config('test.golden_coin_roll','0',true);
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,v_user::text||'@golden.test','{"username":"GoldenCardQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();

  select * into v_regular from public.cards
    where owner_id=v_user and category='Animal' and copies>0 and not is_golden
    order by id limit 1;
  assert v_regular.id is not null;
  v_regular_copies:=v_regular.copies;

  -- A roll of 99 is the final successful value in the 0..9999 range.
  perform set_config('test.golden_roll','99',true);
  update public.cards set copies=copies+1 where id=v_regular.id;
  select * into v_regular from public.cards where id=v_regular.id;
  select * into v_golden from public.cards
    where owner_id=v_user and source_catalog_id is not distinct from v_regular.source_catalog_id and is_golden
      and name=v_regular.name and category=v_regular.category;
  assert v_golden.id is not null and v_golden.copies=1;
  assert (select copies=v_regular_copies from public.cards where id=v_regular.id);

  -- A roll of 200 is outside both the 1% Golden and 1% Monochrome windows.
  -- A legacy reward that increments the Golden stack returns to Standard.
  perform set_config('test.golden_roll','200',true);
  update public.cards set copies=copies+1 where id=v_golden.id;
  assert coalesce((select copies=v_regular_copies+1 from public.cards where id=v_regular.id),false),
    format('Expected regular copies %s after a non-Golden roll; found %s',
      v_regular_copies+1,
      coalesce((select copies::text from public.cards where id=v_regular.id),'missing card'));
  assert coalesce((select copies=1 from public.cards where id=v_golden.id),false),
    format('Expected one Golden copy after a non-Golden roll; found %s',
      coalesce((select copies::text from public.cards where id=v_golden.id),'missing card'));

  assert public.bf_golden_breed_coin_payout(1,0)=1000;
  assert public.bf_golden_breed_coin_payout(10,99)=1000;
  assert public.bf_golden_breed_coin_payout(11,0)=2000;
  assert public.bf_golden_breed_coin_payout(11,10)=1000;
  assert public.bf_golden_breed_coin_payout(19,89)=2000;
  assert public.bf_golden_breed_coin_payout(19,90)=1000;
  assert public.bf_golden_breed_coin_payout(20,99)=2000;
  assert public.bf_golden_breed_coin_payout(30,99)=3000;
  assert public.bf_golden_breed_coin_payout(99,0)=10000;
  assert public.bf_golden_breed_coin_payout(99,90)=9000;
  assert public.bf_golden_breed_coin_payout(100,99)=10000;

  select array_agg(id order by element),array_agg(element order by element)
    into v_parents,v_elements
    from (select distinct on (element) id,element from public.cards
      where owner_id=v_user and category='Animal' and copies>0
        and standalone_variant_id is null and is_golden is not true and is_monochrome is not true
      order by element,id limit 2) p;
  assert cardinality(v_parents)=2 and cardinality(v_elements)=2;
  insert into public.cards(owner_id,name,image_path,element,power,category,description,copies,rarity,is_golden)
  values(v_user,'Golden Test Fusion',null,v_elements[1],8,'Animal','QA Golden Fusion',1,'rare',true)
  returning * into v_fusion;
  update public.cards set category='Fusion',recipe=jsonb_build_object('parents',to_jsonb(v_parents)),
    secondary_element=v_elements[2]
  where id=v_fusion.id
  returning * into v_fusion;

  insert into public.bf_care_wallets(user_id,food,fusion_cells)
  values(v_user,100,0)
  on conflict(user_id) do update set food=excluded.food;
  v_start:=public.bf_care_action('prepare_golden_breed',jsonb_build_object(
    'request_id',gen_random_uuid(),'card_id',v_fusion.id,'food_required',19));
  v_task:=(v_start#>>'{state,breeding,id}')::uuid;
  assert (v_start#>>'{state,breeding,is_golden}')::boolean;
  assert jsonb_array_length(v_start#>'{state,golden_cards}')>=1;
  v_start:=public.bf_care_action('start_golden_breed',jsonb_build_object(
    'request_id',gen_random_uuid(),'task_id',v_task));
  assert (v_start#>>'{state,food}')::integer=81;
  assert (select copies=1 and is_golden from public.cards where id=v_fusion.id);
  v_stamp:=clock_timestamp()-interval '6 hours 1 second';
  update public.bf_care_breeding set started_at=v_stamp,ends_at=v_stamp+interval '6 hours' where user_id=v_user;
  v_claim:=public.bf_care_action('claim_golden_breed',jsonb_build_object(
    'request_id',v_claim_request,'task_id',v_task));
  assert (v_claim#>>'{event,coins}')::integer=2000;
  assert (v_claim#>>'{event,card_retained}')::boolean;
  assert (select copies=1 and is_golden from public.cards where id=v_fusion.id);
  perform public.bf_care_action('claim_golden_breed',jsonb_build_object(
    'request_id',v_claim_request,'task_id',v_task));
  assert (select count(*)=1 from public.bf_coin_events
    where user_id=v_user and kind='care' and amount=2000
      and details->>'is_golden'='true'),
    format('Expected one 2,000-coin Golden care event; weekend=%s; matching events=%s',
      public.bf_is_double_reward_weekend(clock_timestamp()),
      coalesce((select jsonb_agg(jsonb_build_object('amount',amount,'details',details))::text
        from public.bf_coin_events where user_id=v_user and kind='care'
          and details->>'is_golden'='true'),'[]'));

  assert position('bf.golden_roll_suppressed' in pg_get_functiondef(
    'public.bf_trade_settle(uuid,uuid,boolean,uuid)'::regprocedure))>0;
  assert position('is_golden' in pg_get_functiondef(
    'public.bf_trade_settle(uuid,uuid,boolean,uuid)'::regprocedure))>0;
  raise notice 'PASS: 1%% Golden pull split, reward milestones, Golden Fusion eligibility, retained copy, and idempotent coin payout.';
end
$test$;

rollback;
