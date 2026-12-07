begin;

do $test$
declare
  backfill_user uuid := 'b2490000-0000-0000-0000-000000000001';
  future_user uuid := 'b2490000-0000-0000-0000-000000000002';
  month_value date := date_trunc('month',clock_timestamp() at time zone 'UTC')::date;
begin
  assert (select wins from public.bf_minigame_league_progress
    where user_id=backfill_user and game='blackjack' and month_start=month_value)=20,
    'Current-month Blackjack pushes must be backfilled into monthly league wins';
  assert (select count(*) from public.bf_minigame_league_awards
    where user_id=backfill_user and game='blackjack'
      and month_start=month_value and win_count=20 and reward_type='rare')=1,
    'A backfilled push that reaches 20 wins must grant the normal milestone exactly once';

  insert into auth.users(id,email,raw_user_meta_data)
  values(future_user,'blackjack-league-future@test.invalid',
    '{"username":"BlackjackLeagueFutureQA"}');
  insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)
  values(future_user,'blackjack','dealer',gen_random_uuid(),'draw',clock_timestamp());
  assert (select wins from public.bf_minigame_league_progress
    where user_id=future_user and game='blackjack' and month_start=month_value)=1,
    'New Blackjack ties must count as one monthly league win';

  insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)
  values(future_user,'blackjack','dealer',gen_random_uuid(),'loss',clock_timestamp());
  assert (select wins from public.bf_minigame_league_progress
    where user_id=future_user and game='blackjack' and month_start=month_value)=1,
    'Blackjack losses must remain losses for monthly league progress';

  insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)
  values(future_user,'chess','normal',gen_random_uuid(),'draw',clock_timestamp());
  assert not exists(select 1 from public.bf_minigame_league_progress
    where user_id=future_user and game='chess' and month_start=month_value),
    'Draws in other minigames must not count as league wins';
  raise notice 'PASS Blackjack league ties: current-month backfill, milestone award, future draws, losses and other games';
end
$test$;

rollback;
