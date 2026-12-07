begin;

insert into auth.users(id, email, is_anonymous, created_at, raw_user_meta_data)
values
  ('e2730000-0000-0000-0000-000000000001', 'welcome-new@game.test', false, clock_timestamp(), '{"username":"WelcomeNew"}'),
  ('e2730000-0000-0000-0000-000000000002', 'welcome-old@game.test', false, clock_timestamp() - interval '9 days', '{"username":"WelcomeOld"}'),
  ('e2730000-0000-0000-0000-000000000003', null, true, clock_timestamp(), '{"username":"WelcomeGuest"}');

do $test$
declare
  new_id uuid := 'e2730000-0000-0000-0000-000000000001';
  old_id uuid := 'e2730000-0000-0000-0000-000000000002';
  guest_id uuid := 'e2730000-0000-0000-0000-000000000003';
  welcome public.bf_inbox_messages;
  state jsonb;
  blocked boolean := false;
begin
  select m.* into welcome
  from public.bf_inbox_messages m
  join public.bf_inbox_recipients r on r.message_id=m.id
  where r.user_id=new_id and m.request_payload->>'kind'='welcome_package';
  assert welcome.id is not null, 'New registered player should receive a welcome Inbox message';
  assert jsonb_array_length(welcome.gifts)=3, 'Welcome package should contain three gift lines';
  assert welcome.gifts @> '[{"kind":"coins","quantity":4000}]'::jsonb, 'Welcome package should grant 4,000 coins';
  assert welcome.gifts @> '[{"kind":"crate","key":"wild","quantity":3}]'::jsonb, 'Welcome package should grant three Wild Crates';
  assert welcome.gifts @> '[{"kind":"fusion_cells","quantity":1}]'::jsonb, 'Welcome package should grant one Fusion Cell';

  update auth.users set is_anonymous=false where id=guest_id;
  update auth.users set is_anonymous=false where id=guest_id;
  assert (select count(*)=1
    from public.bf_inbox_recipients r join public.bf_inbox_messages m on m.id=r.message_id
    where r.user_id=guest_id and m.request_payload->>'kind'='welcome_package'),
    'Guest conversion should deliver exactly one welcome message';

  perform set_config('request.jwt.claim.sub', new_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub',new_id,'is_anonymous',false)::text, true);
  state := public.bf_trade_market_state();
  assert (state->>'trade_allowed')::boolean is false, 'New registered player should not trade during the first week';
  begin
    perform public.bf_trade_market_action('create_listing',
      jsonb_build_object('request_id','e2730000-0000-0000-0000-000000000011',
        'title','Too soon','assets','{"coins":0,"cells":0,"variant_tokens":0,"cards":[],"variants":[],"crates":[],"vouchers":[]}'::jsonb));
  exception when insufficient_privilege then
    blocked := sqlerrm like 'Trading is locked for new accounts until %';
  end;
  assert blocked, 'New registered player trade mutations must be rejected server-side';

  perform set_config('request.jwt.claim.sub', old_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub',old_id,'is_anonymous',false)::text, true);
  state := public.bf_trade_market_state();
  assert (state->>'trade_allowed')::boolean is true, 'Accounts older than seven days should remain trade-enabled';

  perform set_config('request.jwt.claim.sub', guest_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub',guest_id,'is_anonymous',true)::text, true);
  blocked := false;
  begin
    perform public.bf_trade_market_state();
  exception when insufficient_privilege then
    blocked := sqlerrm like 'Register this guest profile%';
  end;
  assert blocked, 'Guest accounts should remain ineligible for Trading Market access';
end
$test$;

rollback;
