\set ON_ERROR_STOP on
begin;
-- Keep progression assertions stable regardless of the game calendar.
create or replace function public.bf_is_double_reward_weekend(p_at timestamptz default clock_timestamp())
returns boolean language sql immutable as $weekday$
  select false
$weekday$;

do $test$
declare
  u uuid:=gen_random_uuid();
  c uuid;
  c2 uuid;
  r jsonb;
  s jsonb;
  req uuid;
  threshold bigint;
  source_text text;
begin
  insert into auth.users(id,email,raw_user_meta_data)
    values(u,u::text||'@care-xp.test',jsonb_build_object('username','CareXpQA'||left(u::text,8)));
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.initialize_profile();
  select id into c from public.cards where owner_id=u and copies>0 and category='Animal' order by id limit 1;
  select id into c2 from public.cards where owner_id=u and copies>0 and category='Animal' and id<>c order by id limit 1;
  assert c is not null and c2 is not null;
  perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));

  -- Treat XP is reduced to one-fifth of the previous rate, with food still fully spent.
  update public.bf_care_wallets set food=20 where user_id=u;
  update public.bf_companions set level=1,xp=190,last_tick=clock_timestamp() where card_id=c;
  r:=public.bf_care_action('feed',jsonb_build_object('quantity',20,'request_id',gen_random_uuid()));
  assert coalesce((r#>>'{state,progress,xp}')::bigint=294,false),
    format('Expected 294 XP after feeding; weekend=%s; progress=%s; event=%s',
      public.bf_is_double_reward_weekend(clock_timestamp()),
      coalesce(r#>'{state,progress}','{}'::jsonb),coalesce(r->'event','{}'::jsonb));
  assert coalesce((r#>>'{event,pet_xp}')::bigint=104,false),
    format('Expected 104 Pet XP in the feed event; got %s; event=%s; progress=%s',
      coalesce(r#>>'{event,pet_xp}','null'),coalesce(r->'event','{}'::jsonb),
      coalesce(r#>'{state,progress}','{}'::jsonb));
  assert (select food=0 from public.bf_care_wallets where user_id=u);

  -- Claim behavior stays independent of the feed-rate change. Seed enough XP
  -- for three current-schema thresholds, then verify one-at-a-time and claim-all.
  update public.bf_companions
    set xp=public.bf_care_xp_needed(1)+public.bf_care_xp_needed(2)+public.bf_care_xp_needed(3)+50
    where card_id=c;
  req:=gen_random_uuid();
  r:=public.bf_care_claim_levels('claim_level',jsonb_build_object(
    'level',1,'claim_all',false,'request_id',req
  ));
  assert (r#>>'{event,levels_claimed}')::integer=1;
  assert (r#>>'{state,progress,level}')::bigint=2;
  assert (r#>>'{state,progress,xp}')::bigint=
    public.bf_care_xp_needed(2)+public.bf_care_xp_needed(3)+50;
  assert (r#>>'{event,more_levels_ready}')::boolean;

  r:=public.bf_care_claim_levels('claim_level',jsonb_build_object(
    'level',2,'claim_all',true,'request_id',gen_random_uuid()
  ));
  assert (r#>>'{event,levels_claimed}')::integer=2;
  assert (r#>>'{state,progress,level}')::bigint=4;
  assert (r#>>'{state,progress,xp}')::bigint=50;

  -- Max uses every available meal even when the pet has not claimed a level.
  update public.bf_care_wallets set food=7 where user_id=u;
  r:=public.bf_care_action('feed',jsonb_build_object('quantity','max','request_id',gen_random_uuid()));
  assert (r#>>'{event,quantity}')::integer=7;
  assert (r#>>'{state,progress,xp}')::bigint=80;
  assert (select food=0 from public.bf_care_wallets where user_id=u);

  -- Slot pets support the same one-at-a-time and claim-all choices.
  perform public.bf_care_action('assign_slot',jsonb_build_object(
    'slot_number',2,'card_id',c2,'request_id',gen_random_uuid()
  ));
  update public.bf_care_wallets set food=5 where user_id=u;
  r:=public.bf_care_action('feed_slot',jsonb_build_object(
    'card_id',c2,'quantity',5,'request_id',gen_random_uuid()
  ));
  assert (r#>>'{event,pet_xp}')::bigint=22;
  update public.bf_companions set level=1,
    xp=public.bf_care_xp_needed(1)+public.bf_care_xp_needed(2)+80,
    last_tick=clock_timestamp() where card_id=c2;
  r:=public.bf_care_claim_levels('claim_slot_level',jsonb_build_object(
    'slot_number',2,'level',1,'claim_all',false,'request_id',gen_random_uuid()
  ));
  assert (r#>>'{event,levels_claimed}')::integer=1;
  assert (select level=2 and xp=public.bf_care_xp_needed(2)+80 from public.bf_companions where card_id=c2);
  r:=public.bf_care_claim_levels('claim_slot_level',jsonb_build_object(
    'slot_number',2,'level',2,'claim_all',true,'request_id',gen_random_uuid()
  ));
  assert (r#>>'{event,levels_claimed}')::integer=1;
  assert (select level=3 and xp=80 from public.bf_companions where card_id=c2);

  -- The former 100,000 level ceiling is gone and passive XP can pass a threshold.
  threshold:=public.bf_care_xp_needed(100001::bigint);
  update public.bf_companions
    set level=100001,xp=threshold-5,last_tick=clock_timestamp()-interval '1 hour'
    where card_id=c;
  s:=public.bf_care_state();
  assert (s#>>'{progress,level}')::bigint=100001;
  assert (s#>>'{progress,xp}')::bigint=threshold+5;

  assert public.bf_pet_pill_cost_for_levels(99,1)=1
    and public.bf_pet_pill_cost_for_levels(100,1)=2
    and public.bf_pet_pill_cost_for_levels(199,1)=2
    and public.bf_pet_pill_cost_for_levels(200,1)=3
    and public.bf_pet_pill_cost_for_levels(299,1)=3
    and public.bf_pet_pill_cost_for_levels(300,1)=4
    and public.bf_pet_pill_cost_for_levels(99,2)=3
    and public.bf_pet_pill_cost_for_levels(199,2)=5;
  update public.bf_care_wallets set pet_pills=1000 where user_id=u;
  update public.bf_companions set level=99,xp=250,last_tick=clock_timestamp() where card_id=c;
  req:=gen_random_uuid();
  r:=public.bf_pet_pills_use(c,2,req);
  assert r->>'level'='101' and r->>'xp'='250' and r->>'pills_used'='3'
    and r->>'pet_pills'='997',
    'Claiming across level 100 charges both level bands and preserves XP';
  assert public.bf_pet_pills_use(c,2,req)->>'pet_pills'='997',
    'A repeated multi-level request does not charge the pills twice';

  update public.bf_companions set level=199,xp=250,last_tick=clock_timestamp() where card_id=c;
  req:=gen_random_uuid();
  r:=public.bf_pet_pill_use(c,req);
  assert r->>'level'='200' and r->>'pills_used'='2' and r->>'pet_pills'='995',
    'The single-level RPC also charges the correct band price';
  update public.bf_companions set level=200,xp=250,last_tick=clock_timestamp() where card_id=c;
  r:=public.bf_pet_pills_use(c,1,gen_random_uuid());
  assert r->>'level'='201' and r->>'pills_used'='3' and r->>'pet_pills'='992',
    'The next band charges three Pet Pills per level';

  source_text:=pg_get_functiondef('public.bf_care_action_before_pet_slots(text,jsonb)'::regprocedure);
  assert strpos(source_text,'next_xp:=p.xp+cxp;')>0;
  source_text:=pg_get_functiondef('public.bf_care_tick()'::regprocedure);
  assert strpos(source_text,'xp=xp+hours*10')>0;
  source_text:=pg_get_functiondef('public.bf_pet_pills_use(uuid,integer,uuid)'::regprocedure);
  assert strpos(source_text,'100000')=0;
  assert strpos(source_text,'bf_pet_pill_cost_for_levels')>0
    and strpos(source_text,'pills_used')>0;

  raise notice 'PASS: Care XP, uncapped progression, and progressively priced Pet Pill claims.';
end
$test$;
rollback;
