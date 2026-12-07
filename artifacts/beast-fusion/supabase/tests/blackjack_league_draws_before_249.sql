begin;

-- Seed 19 real league wins and one push before migration 249. The push must
-- still be stored as a draw, then be replayed as the 20th league win.
do $fixture$
declare
  fixture_user uuid := 'b2490000-0000-0000-0000-000000000001';
  enabled_at timestamptz;
  base_time timestamptz;
  fixture_month_start date := date_trunc('month',clock_timestamp() at time zone 'UTC')::date;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(fixture_user,'blackjack-league-backfill@test.invalid',
    '{"username":"BlackjackLeagueBackfillQA"}');

  select config.enabled_at into enabled_at
  from public.bf_minigame_league_config config
  where config.singleton;
  base_time := greatest(
    clock_timestamp(),
    enabled_at,
    fixture_month_start::timestamp at time zone 'UTC'
  );

  insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)
  select fixture_user,'blackjack','dealer',gen_random_uuid(),'win',
    base_time + candidate.index * interval '1 second'
  from generate_series(1,19) as candidate(index);

  insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)
  values(fixture_user,'blackjack','dealer',gen_random_uuid(),'draw',
    base_time + interval '1 minute');

  assert (select progress.wins from public.bf_minigame_league_progress progress
    where progress.user_id=fixture_user and progress.game='blackjack'
      and progress.month_start=fixture_month_start)=19,
    'The pre-migration draw must not be counted before the new rule';
  assert not exists(select 1 from public.bf_minigame_league_awards award
    where award.user_id=fixture_user and award.game='blackjack'
      and award.month_start=fixture_month_start),
    'The 19-win fixture must not receive the 20-win reward before backfill';
end
$fixture$;

commit;
