update public.bf_supporter_missed_claim_policy
set eligible_from=date '2000-01-03'
where singleton;

insert into auth.users(id,email,raw_user_meta_data) values
  ('75800000-0000-0000-0000-000000000001','supporter-missed-paid@game.test','{"username":"MissedPaidSupporterQA"}'),
  ('75800000-0000-0000-0000-000000000002','supporter-missed-admin@game.test','{"username":"MissedAdminSupporterQA"}'),
  ('75800000-0000-0000-0000-000000000003','supporter-missed-admin-actor@game.test','{"username":"MissedSupporterAdminActorQA"}')
on conflict(id) do nothing;

insert into public.bf_store_orders(
  id,user_id,request_id,sku,quantity,price_cents,plan_id,status,buyer_eligibility_confirmed_at
) values(
  '75800000-0000-0000-0000-000000000011',
  '75800000-0000-0000-0000-000000000001',
  '75800000-0000-0000-0000-000000000021',
  'supporter-30',1,500,'plan_supporter_missed_test','fulfilled',clock_timestamp()
);

insert into public.bf_supporter_entitlements(
  user_id,source,source_order_id,granted_at,expires_at
) values(
  '75800000-0000-0000-0000-000000000001',
  'whop',
  '75800000-0000-0000-0000-000000000011',
  timestamptz '2000-01-03 10:00:00-05',
  timestamptz '2000-01-06 00:00:00-05'
);
insert into public.bf_supporter_entitlements(
  user_id,source,actor_id,request_id,reason,granted_at,expires_at
) values(
  '75800000-0000-0000-0000-000000000002',
  'admin',
  '75800000-0000-0000-0000-000000000003',
  '75800000-0000-0000-0000-000000000022',
  'Supporter missed-claim recovery test',
  timestamptz '2000-01-04 18:00:00-05',
  timestamptz '2000-01-05 10:00:00-05'
);

-- A manual claim prevents an Inbox copy for that Eastern date.
insert into public.bf_supporter_daily_claims(
  user_id,claim_date,request_id,amount,receipt,claimed_at
) values(
  '75800000-0000-0000-0000-000000000001',
  date '2000-01-04',
  '75800000-0000-0000-0000-000000000031',
  2000,
  '{"amount":2000}'::jsonb,
  timestamptz '2000-01-04 20:00:00-05'
);

do $delivery$
declare
  first_result jsonb;
  retry_result jsonb;
begin
  first_result:=public.bf_supporter_missed_claims_send(
    timestamptz '2000-01-07 01:00:00-05'
  );
  assert first_result->>'delivered'='4';

  retry_result:=public.bf_supporter_missed_claims_send(
    timestamptz '2000-01-07 02:00:00-05'
  );
  assert retry_result->>'delivered'='0';

  assert (
    select count(*)=2
    from public.bf_supporter_missed_claim_deliveries
    where user_id='75800000-0000-0000-0000-000000000001'
  );
  assert (
    select count(*)=2
    from public.bf_supporter_missed_claim_deliveries
    where user_id='75800000-0000-0000-0000-000000000002'
  );
  assert not exists (
    select 1 from public.bf_supporter_missed_claim_deliveries
    where user_id='75800000-0000-0000-0000-000000000001'
      and claim_date in(date '2000-01-02',date '2000-01-04',date '2000-01-06',date '2000-01-07')
  );
  assert not exists (
    select 1 from public.bf_supporter_missed_claim_deliveries
    where user_id='75800000-0000-0000-0000-000000000002'
      and claim_date in(date '2000-01-03',date '2000-01-06',date '2000-01-07')
  );
  assert (
    select count(*)=4
    from public.bf_inbox_messages m
    join public.bf_supporter_missed_claim_deliveries d on d.message_id=m.id
    join public.bf_inbox_recipients r on r.message_id=m.id and r.user_id=d.user_id
    where m.title='Your Supporter stipend is ready'
      and m.audience='player'
      and m.gifts='[{"kind":"coins","quantity":2000,"name":"Coins"}]'::jsonb
  );

  raise notice 'PASS: missed Supporter days become one fixed 2,000-coin Inbox gift per day, manual claims are excluded, retries do not duplicate, and the Inbox claim pays once.';
end
$delivery$;

select set_config(
  'test.supporter_missed_message_id',
  (
    select d.message_id::text
    from public.bf_supporter_missed_claim_deliveries d
    where d.user_id='75800000-0000-0000-0000-000000000001'
      and d.claim_date=date '2000-01-03'
  ),
  false
);
select set_config(
  'request.jwt.claim.sub',
  '75800000-0000-0000-0000-000000000001',
  false
);
set role authenticated;
do $claim$
declare
  v_message_id uuid:=current_setting('test.supporter_missed_message_id')::uuid;
  v_first jsonb;
  v_retry jsonb;
begin
  assert v_message_id is not null;
  v_first:=public.bf_inbox_claim(v_message_id);
  assert v_first->'gifts'->0->>'quantity'='2000';
  v_retry:=public.bf_inbox_claim(v_message_id);
  assert v_retry->>'already_applied'='true';
end
$claim$;
reset role;

do $verify_claim$
declare
  v_message_id uuid;
begin
  select d.message_id into v_message_id
  from public.bf_supporter_missed_claim_deliveries d
  where d.user_id='75800000-0000-0000-0000-000000000001'
    and d.claim_date=date '2000-01-03';
  assert (
    select count(*)=1 and min(amount)=2000
    from public.bf_coin_events
    where user_id='75800000-0000-0000-0000-000000000001'
      and event_key='inbox:'||v_message_id::text||':1'
  );
  raise notice 'PASS: the missed Supporter Inbox gift is claimable once for exactly 2,000 coins.';
end
$verify_claim$;
