\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_user_id uuid:=gen_random_uuid();
  active_card uuid;
  slot_card uuid;
  request_id uuid;
  result jsonb;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user_id,v_user_id::text||'@care-quick-feed.test',
    jsonb_build_object('username','CareQuickFeed'||left(v_user_id::text,8)));
  perform set_config('request.jwt.claim.sub',v_user_id::text,true);
  perform public.initialize_profile();
  select id into active_card from public.cards
    where owner_id=v_user_id and copies>0 and category='Animal' order by id limit 1;
  select id into slot_card from public.cards
    where owner_id=v_user_id and copies>0 and category='Animal' and id<>active_card
    order by id limit 1;
  assert active_card is not null and slot_card is not null;
  perform public.bf_care_action('select',jsonb_build_object(
    'card_id',active_card,'request_id',gen_random_uuid()
  ));
  perform public.bf_care_action('assign_slot',jsonb_build_object(
    'slot_number',2,'card_id',slot_card,'request_id',gen_random_uuid()
  ));

  update public.bf_care_wallets set food=3 where user_id=v_user_id;
  update public.bf_companions set level=1,xp=0,hunger=70,
    hunger_updated_at=clock_timestamp() where card_id=slot_card;
  request_id:=gen_random_uuid();
  result:=public.bf_care_action('feed_slot',jsonb_build_object(
    'card_id',slot_card,'quantity',3,'quick_feed',true,'request_id',request_id
  ));
  assert (result#>>'{event,quantity}')::integer=3;
  assert (result#>>'{event,pet_xp}')::integer=12;
  assert (select hunger=100 from public.bf_companions where card_id=slot_card);
  assert (select food=0 from public.bf_care_wallets where user_id=v_user_id);

  result:=public.bf_care_action('feed_slot',jsonb_build_object(
    'card_id',slot_card,'quantity',3,'quick_feed',true,'request_id',request_id
  ));
  assert (result#>>'{event,quantity}')::integer=3;
  assert (select food=0 from public.bf_care_wallets where user_id=v_user_id);

  -- Feeding keeps the full amount and carries Pet XP through level thresholds.
  update public.bf_care_wallets set food=5 where user_id=v_user_id;
  update public.bf_companions set xp=public.bf_care_xp_needed(1)-10,hunger=50,
    hunger_updated_at=clock_timestamp() where card_id=slot_card;
  result:=public.bf_care_action('feed_slot',jsonb_build_object(
    'card_id',slot_card,'quantity',5,'quick_feed',true,'request_id',gen_random_uuid()
  ));
  assert (result#>>'{event,quantity}')::integer=5;
  assert (result#>>'{event,pet_xp}')::integer=22;
  assert (select hunger=100 and xp>public.bf_care_xp_needed(level)
    from public.bf_companions where card_id=slot_card);
  assert (select food=0 from public.bf_care_wallets where user_id=v_user_id);
end
$test$;

rollback;
