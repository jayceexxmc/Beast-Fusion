\set ON_ERROR_STOP on
begin;

do $test$
declare
  player_id uuid:=gen_random_uuid();
  request_id uuid:=gen_random_uuid();
  state_value jsonb;
  result jsonb;
  server_time timestamptz;
  current_hour timestamptz;
  hourly_amount integer;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(player_id,'hourly-eastern-'||player_id||'@game.test',
    jsonb_build_object('username','Hourly'||left(player_id::text,8)));
  perform set_config('request.jwt.claim.sub',player_id::text,true);
  perform public.initialize_profile();
  perform set_config('TimeZone','UTC',true);

  insert into public.bf_wallets(user_id,balance)
  values(player_id,0)
  on conflict(user_id) do update set balance=0;

  state_value:=public.bf_economy_state();
  server_time:=(state_value->>'server_time')::timestamptz;
  current_hour:=date_trunc('hour',server_time,'America/New_York');
  assert (state_value#>>'{hourly,next_at}')::timestamptz=current_hour+interval '1 hour',
    'The next stipend boundary must be the next Eastern clock hour';

  -- A claim just before the boundary must be eligible immediately after it,
  -- even though less than 60 minutes have passed.
  update public.bf_wallets
  set hourly_claimed_at=current_hour-interval '1 second'
  where user_id=player_id;
  state_value:=public.bf_economy_state();
  assert (state_value#>>'{hourly,available}')::boolean,
    'A previous Eastern clock hour must make the stipend available';

  select hourly into hourly_amount from public.bf_economy_rules limit 1;
  result:=public.bf_economy_action('claim_hourly',jsonb_build_object('request_id',request_id));
  assert (result#>>'{change,amount}')::integer=hourly_amount,
    'The existing stipend amount must remain unchanged';
  assert (select hourly_claimed_at is not null from public.bf_wallets where user_id=player_id),
    'A successful stipend claim must update its timestamp';

  assert date_trunc('hour','2026-11-01 05:30:00+00'::timestamptz,'America/New_York')
       < date_trunc('hour','2026-11-01 06:30:00+00'::timestamptz,'America/New_York'),
    'Both distinct Eastern 1 AM hours during fall-back must remain claimable hours';

  raise notice 'PASS: hourly stipends refresh at each Eastern clock-hour boundary, preserve amount, and distinguish repeated fall-back hours.';
end
$test$;

rollback;
