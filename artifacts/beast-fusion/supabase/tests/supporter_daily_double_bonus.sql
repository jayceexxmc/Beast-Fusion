insert into auth.users(id,email,raw_user_meta_data) values
  ('75700000-0000-0000-0000-000000000001','supporter-paid@game.test','{"username":"PaidSupporterQA"}'),
  ('75700000-0000-0000-0000-000000000002','supporter-admin@game.test','{"username":"AdminSupporterQA"}'),
  ('75700000-0000-0000-0000-000000000003','supporter-admin-actor@game.test','{"username":"SupporterAdminActorQA"}')
on conflict(id) do nothing;

insert into public.bf_store_orders(
  id,user_id,request_id,sku,quantity,price_cents,plan_id,status,buyer_eligibility_confirmed_at
) values(
  '75700000-0000-0000-0000-000000000011',
  '75700000-0000-0000-0000-000000000001',
  '75700000-0000-0000-0000-000000000021',
  'supporter-30',1,500,'plan_supporter_test','fulfilled',clock_timestamp()
);
insert into public.bf_supporter_entitlements(
  user_id,source,source_order_id,expires_at
) values(
  '75700000-0000-0000-0000-000000000001',
  'whop',
  '75700000-0000-0000-0000-000000000011',
  clock_timestamp()+interval '30 days'
);
insert into public.bf_supporter_entitlements(
  user_id,source,actor_id,request_id,reason,expires_at
) values(
  '75700000-0000-0000-0000-000000000002',
  'admin',
  '75700000-0000-0000-0000-000000000003',
  '75700000-0000-0000-0000-000000000022',
  'Supporter bonus scope test',
  clock_timestamp()+interval '30 days'
);

insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
select 'Supporter Bonus Mythical '||element||' '||left(gen_random_uuid()::text,8),
  element,7,'mythical','test animal',900000+row_number() over()
from (values('Air'),('Earth'),('Water')) as elements(element);

do $test$
declare
  weekday timestamptz;
  saturday timestamptz;
  before_xp bigint;
  after_xp bigint;
  reward_card public.cards;
begin
  weekday:=(
    date_trunc('week',clock_timestamp() at time zone 'America/New_York')
      +interval '7 days 12 hours'
  ) at time zone 'America/New_York';
  saturday:=weekday+interval '5 days';
  assert public.bf_supporter_pack_bonus_active(
    '75700000-0000-0000-0000-000000000001',weekday
  );
  assert not public.bf_supporter_pack_bonus_active(
    '75700000-0000-0000-0000-000000000002',weekday
  );
  assert public.bf_user_reward_bonus_active(
    '75700000-0000-0000-0000-000000000001',weekday
  );
  assert not public.bf_user_reward_bonus_active(
    '75700000-0000-0000-0000-000000000002',weekday
  );
  assert public.bf_user_reward_bonus_active(
    '75700000-0000-0000-0000-000000000002',saturday
  );

  assert public.bf_triple_mythic_fusion_available();
  reward_card:=public.bf_blessed_fusion(
    '75700000-0000-0000-0000-000000000001',
    '75700000-0000-0000-0000-000000000041'
  );
  assert reward_card.id is not null;
  assert reward_card.rarity='mythical'
    and reward_card.secondary_element is not null
    and reward_card.tertiary_element is not null;

  perform public.bf_credit_coins(
    '75700000-0000-0000-0000-000000000001',
    'supporter-bonus-test','minigame',100,'{}'::jsonb
  );
  assert (
    select amount=200
    from public.bf_coin_events
    where user_id='75700000-0000-0000-0000-000000000001'
      and event_key='supporter-bonus-test'
  );

  select total_xp into before_xp from public.profiles
  where id='75700000-0000-0000-0000-000000000001';
  update public.profiles set total_xp=total_xp+10
  where id='75700000-0000-0000-0000-000000000001';
  select total_xp into after_xp from public.profiles
  where id='75700000-0000-0000-0000-000000000001';
  assert after_xp=before_xp+20;
end
$test$;

select set_config(
  'request.jwt.claim.sub',
  '75700000-0000-0000-0000-000000000001',
  false
);
set role authenticated;
do $claim$
declare
  state jsonb;
  receipt jsonb;
begin
  state:=public.bf_supporter_state();
  assert state->>'amount'='2000';
  receipt:=public.bf_supporter_claim('75700000-0000-0000-0000-000000000031');
  assert receipt->>'amount'='2000';
end
$claim$;
reset role;

do $verify$
begin
  assert (
    select amount=2000 and receipt->>'amount'='2000'
    from public.bf_supporter_daily_claims
    where user_id='75700000-0000-0000-0000-000000000001'
  );
  assert (
    select amount=2000
    from public.bf_coin_events
    where user_id='75700000-0000-0000-0000-000000000001'
      and event_key like 'supporter-daily:%'
  );
  insert into public.bf_supporter_daily_claims(
    user_id,claim_date,request_id,amount,receipt
  ) values(
    '75700000-0000-0000-0000-000000000002',
    date '2026-11-01',
    '75700000-0000-0000-0000-000000000032',
    1000,
    '{"amount":1000}'::jsonb
  );
  assert (
    select amount=1000
    from public.bf_supporter_daily_claims
    where user_id='75700000-0000-0000-0000-000000000002'
      and claim_date=date '2026-11-01'
  );
  raise notice 'PASS: paid Supporter access keeps the 2x bonus active, admin grants do not, XP and coins double, and the fixed daily claim pays 2,000 while preserving older receipts.';
end
$verify$;
