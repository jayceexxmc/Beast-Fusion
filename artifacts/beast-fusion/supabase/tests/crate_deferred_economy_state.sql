do $test$
declare
  test_user uuid := gen_random_uuid();
  state jsonb;
begin
  perform set_config('request.jwt.claim.sub', test_user::text, true);
  perform set_config('bf.defer_crate_state', test_user::text, true);

  state := public.bf_economy_state();
  if state <> '{}'::jsonb then
    raise exception 'A deferred crate transaction unexpectedly built an economy snapshot';
  end if;

  raise notice 'PASS: deferred crate transactions skip the full economy snapshot.';
end
$test$;
