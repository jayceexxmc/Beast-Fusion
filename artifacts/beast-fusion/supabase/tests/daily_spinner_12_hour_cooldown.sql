\set ON_ERROR_STOP on
begin;

do $test$
declare
  player_id uuid:=gen_random_uuid();
  prior_request uuid:=gen_random_uuid();
  next_request uuid:=gen_random_uuid();
  prior_claim timestamptz:=clock_timestamp()-interval '11 hours 59 minutes';
  state_value jsonb;
  claim_result jsonb;
  blocked boolean:=false;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(player_id,'spinner-twelve-hour-'||player_id||'@game.test',
    jsonb_build_object('username','Spinner'||left(player_id::text,8)));
  perform set_config('request.jwt.claim.sub',player_id::text,true);
  perform public.initialize_profile();

  insert into public.bf_daily_spinner_claims(user_id,request_id,claimed_at,reward_category,receipt)
  values(player_id,prior_request,prior_claim,'common','{}'::jsonb);

  state_value:=public.bf_daily_spinner_state();
  assert (state_value#>>'{next_at}')::timestamptz=prior_claim+interval '12 hours',
    'The spinner state must expose a twelve-hour next-claim time';

  begin
    perform public.bf_daily_spinner_claim(next_request);
  exception when others then
    blocked:=sqlerrm like 'Your next spinner claim is available at %';
  end;
  assert blocked,'A claim must remain blocked until twelve hours have elapsed';

  update public.bf_daily_spinner_claims
  set claimed_at=clock_timestamp()-interval '12 hours 1 minute'
  where user_id=player_id and request_id=prior_request;
  state_value:=public.bf_daily_spinner_state();
  assert (state_value->>'eligible')::boolean,
    'The test player must have a complete Daily Spinner reward pool';
  assert (state_value->>'available')::boolean,
    'The spinner must become available after twelve hours';

  claim_result:=public.bf_daily_spinner_claim(next_request);
  assert (claim_result#>>'{next_at}')::timestamptz
    =(claim_result#>>'{claimed_at}')::timestamptz+interval '12 hours',
    'A successful spin receipt must use the twelve-hour cooldown';

  raise notice 'PASS: Daily Spinner remains blocked before twelve hours and becomes claimable afterward.';
end
$test$;

rollback;
