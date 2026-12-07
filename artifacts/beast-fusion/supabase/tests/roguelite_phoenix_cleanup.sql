\set ON_ERROR_STOP on
do $test$
begin
  if not exists(
    select 1 from public.bf_complex_roguelite_runs r
    join auth.users u on u.id=r.user_id
    where u.email='phoenix-cleanup@game.test'
  ) then
    raise exception 'The pending Phoenix retry fixture was not created.';
  end if;
  if exists(
    select 1 from public.bf_complex_roguelite_runs r
    join auth.users u on u.id=r.user_id
    where u.email='phoenix-cleanup@game.test' and r.phoenix_retry_pending
  ) then
    raise exception 'A stale Phoenix retry remained after relic removal.';
  end if;
end
$test$;
