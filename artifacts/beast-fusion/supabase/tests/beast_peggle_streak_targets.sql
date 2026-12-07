begin;

do $test$
declare
  current_user_id uuid := gen_random_uuid();
  legacy_user_id uuid := gen_random_uuid();
  current_level_id uuid;
  legacy_level_id uuid;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values
    (current_user_id,current_user_id::text||'@peggle-streak.test','{"username":"PeggleStreakQA"}'),
    (legacy_user_id,legacy_user_id::text||'@peggle-streak.test','{"username":"PeggleLegacyStreakQA"}');

  perform set_config('request.jwt.claim.sub',current_user_id::text,true);
  perform public.initialize_profile();
  perform public.bf_peggle_start(current_user_id,'streak-target-start','play','streak-target-seed','marker');
  assert (select orange_total=25 and orange_remaining=25
    from public.bf_peggle_levels where user_id=current_user_id),
    'A fresh run must start with 25 orange objectives';

  select id into current_level_id from public.bf_peggle_levels where user_id=current_user_id;
  update public.bf_peggle_levels set status='won',orange_remaining=0,ended_at=clock_timestamp()
    where id=current_level_id;
  update public.bf_peggle_runs set current_streak=5
    where id=(select run_id from public.bf_peggle_levels where id=current_level_id);
  perform public.bf_peggle_start(current_user_id,'streak-target-six','continue','streak-target-seed-two','marker');
  assert (select orange_total=26 and orange_remaining=26
    from public.bf_peggle_levels where user_id=current_user_id
    order by started_at desc,id desc limit 1),
    'Five consecutive wins must add one orange objective to the next level';

  select id into current_level_id from public.bf_peggle_levels where user_id=current_user_id
    order by started_at desc,id desc limit 1;
  update public.bf_peggle_levels set status='won',orange_remaining=0,ended_at=clock_timestamp()
    where id=current_level_id;
  update public.bf_peggle_runs set current_streak=10
    where id=(select run_id from public.bf_peggle_levels where id=current_level_id);
  perform public.bf_peggle_start(current_user_id,'streak-target-eleven','continue','streak-target-seed-three','marker');
  assert (select orange_total=27 and orange_remaining=27
    from public.bf_peggle_levels where user_id=current_user_id
    order by started_at desc,id desc limit 1),
    'Ten consecutive wins must add two orange objectives to the next level';

  perform set_config('request.jwt.claim.sub',legacy_user_id::text,true);
  perform public.initialize_profile();
  perform public.bf_peggle_start(legacy_user_id,'legacy-streak-start','play','legacy-streak-seed');
  select id into legacy_level_id from public.bf_peggle_levels where user_id=legacy_user_id;
  update public.bf_peggle_levels set status='won',orange_remaining=0,ended_at=clock_timestamp()
    where id=legacy_level_id;
  update public.bf_peggle_runs set current_streak=5
    where id=(select run_id from public.bf_peggle_levels where id=legacy_level_id);
  perform public.bf_peggle_start(legacy_user_id,'legacy-streak-six','continue','legacy-streak-seed-two');
  assert (select orange_total=26 and orange_remaining=26
    from public.bf_peggle_levels where user_id=legacy_user_id
    order by started_at desc,id desc limit 1),
    'The legacy start RPC must use the same streak-scaled target rule';

  raise notice 'PASS: fresh Beast Peggle levels start at 25 targets and every five wins add one target through both start RPCs.';
end
$test$;

rollback;
