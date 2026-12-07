\set ON_ERROR_STOP on
\if :{?allow_rollback_test}
\else
\echo 'Refusing to run without -v allow_rollback_test=on; this test uses a transaction and rolls it back.'
\quit 3
\endif
begin;
do $$
declare
  player uuid:=gen_random_uuid();
  pack_id uuid:=gen_random_uuid();
  session_id uuid:=gen_random_uuid();
  prior_request uuid:=gen_random_uuid();
  current_request uuid;
  reservation jsonb;
  issue jsonb;
  pack jsonb;
  status jsonb;
  today date:=(clock_timestamp() at time zone 'America/New_York')::date;
  i integer;
begin
  insert into auth.users(id,email,raw_user_meta_data)
    values(player,player||'@devotional-pack.test','{"username":"PackReader"}');
  perform set_config('request.jwt.claim.sub',player::text,true);
  perform public.initialize_profile();

  -- A free devotional created earlier on the purchase day counts against the
  -- pack's first 10 credits.
  reservation:=public.bf_ai_devotional_reserve(player,prior_request);
  issue:=public.bf_ai_devotional_issue(player,session_id,prior_request,'Purchase-day test');

  insert into public.bf_store_orders(
    id,user_id,request_id,sku,quantity,price_cents,plan_id,status,checkout_id,buyer_eligibility_confirmed_at
  ) values(pack_id,player,gen_random_uuid(),'devotional-pack-30',1,1000,
    'plan_devotional_pack_test','pending','ch_devotional_pack_test',clock_timestamp());
  perform set_config('request.jwt.claim.role','service_role',true);
  pack:=public.bf_store_server('fulfill',jsonb_build_object(
    'id',pack_id,'checkout_id','ch_devotional_pack_test',
    'payment_id','pay_devotional_pack_test','buyer_id','member_devotional_pack_test'
  ));
  assert (pack->>'pack_active')::boolean and (pack->>'pack_credits')::integer=9,
    'a same-day devotional must count against the 10 Day-1 pack credits';
  assert (pack->>'devotional_pack_total_credits')::integer=300
    and (pack->>'devotional_pack_credits_per_day')::integer=10;

  current_request:=gen_random_uuid();
  reservation:=public.bf_ai_devotional_reserve(player,current_request);
  assert reservation->>'status'='reserved';
  assert (select gen.pack_order_id=pack_id from public.bf_ai_devotional_generations gen
    where gen.user_id=player and gen.request_id=current_request),
    'new generations must reserve a pack credit while a pass is active';
  issue:=public.bf_ai_devotional_issue(player,gen_random_uuid(),current_request,'Pack generation test');
  assert (issue->>'pack_credits')::integer=8 and (issue->>'can_generate')::boolean;

  current_request:=gen_random_uuid();
  reservation:=public.bf_ai_devotional_reserve(player,current_request);
  perform public.bf_ai_devotional_release(player,current_request);
  assert (public.bf_ai_devotional_status(player)->>'pack_credits')::integer=8,
    'a released failed generation must restore its reserved pack credit';

  for i in 1..8 loop
    current_request:=gen_random_uuid();
    reservation:=public.bf_ai_devotional_reserve(player,current_request);
    issue:=public.bf_ai_devotional_issue(player,gen_random_uuid(),current_request,'Pack credit test '||i);
  end loop;
  status:=public.bf_ai_devotional_status(player);
  assert (status->>'pack_credits')::integer=0 and not (status->>'can_generate')::boolean,
    'a player cannot exceed the 10-generation daily pack limit';
  assert (status->>'pack_next_credit_at') is not null,
    'the next daily credit grant must be shown while the pack has days remaining';

  update public.bf_ai_devotional_packs as pack_row
    set start_day=today-1,expires_at=((today+29)::timestamp at time zone 'America/New_York')
    where pack_row.order_id=pack_id;
  assert (public.bf_ai_devotional_status(player)->>'pack_credits')::integer=10,
    'unused credits from earlier days must carry forward';

  update public.bf_ai_devotional_packs as pack_row
    set start_day=today-30,expires_at=(today::timestamp at time zone 'America/New_York')
    where pack_row.order_id=pack_id;
  status:=public.bf_ai_devotional_status(player);
  assert not (status->>'pack_active')::boolean and (status->>'pack_credits')::integer=0,
    'unused pack credits must expire with the pass';

  assert (select position('bf_ai_devotional_pack_grant' in pg_get_functiondef(
    'public.bf_store_server(text,jsonb)'::regprocedure))>0),
    'verified store fulfillment must grant the pack in the order transaction';
end $$;
rollback;
