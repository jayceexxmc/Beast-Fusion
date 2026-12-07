begin;

do $test$
declare
  legacy_user uuid:=gen_random_uuid();
  current_user_id uuid:=gen_random_uuid();
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values
    (legacy_user,legacy_user::text||'@peggle-balls.test','{"username":"PeggleLegacyBallsQA"}'),
    (current_user_id,current_user_id::text||'@peggle-balls.test','{"username":"PeggleCurrentBallsQA"}');

  perform set_config('request.jwt.claim.sub',legacy_user::text,true);
  perform public.initialize_profile();
  perform public.bf_peggle_start(legacy_user,'starting-balls-legacy','play','starting-balls-seed');
  assert (select balls_remaining=7 from public.bf_peggle_levels where user_id=legacy_user),
    'The legacy start endpoint must create levels with seven starting balls';

  perform set_config('request.jwt.claim.sub',current_user_id::text,true);
  perform public.initialize_profile();
  perform public.bf_peggle_start(current_user_id,'starting-balls-current','play','starting-balls-seed','marker');
  assert (select balls_remaining=7 from public.bf_peggle_levels where user_id=current_user_id),
    'The power-up start endpoint must create levels with seven starting balls';
  raise notice 'PASS: both Beast Peggle start endpoints create levels with seven balls.';
end
$test$;

rollback;
