begin;

do $test$
declare
  uid uuid:=gen_random_uuid();
  day_start timestamptz;
  day_end timestamptz;
begin
  insert into auth.users(id,email,raw_user_meta_data)
    values(uid,'quest-minigame-record-'||uid||'@test.invalid',
      jsonb_build_object('username','QuestQA'||substr(replace(uid::text,'-',''),1,10)));
  perform set_config('request.jwt.claim.sub',uid::text,true);
  perform public.initialize_profile();

  day_start:=((clock_timestamp() at time zone 'America/New_York')::date::timestamp at time zone 'America/New_York');
  day_end:=day_start+interval '1 day';

  insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)
    values
      (uid,'chess','easy',gen_random_uuid(),'win',clock_timestamp()),
      (uid,'blackjack','dealer',gen_random_uuid(),'win',clock_timestamp()),
      (uid,'chess','easy',gen_random_uuid(),'loss',clock_timestamp()),
      (uid,'chess','easy',gen_random_uuid(),'win',day_start-interval '1 second');

  assert public.bf_quest_progress(uid,'minigame_any',null,day_start,day_end)=2,
    'Daily any-minigame progress counts wins directly from match records';
  assert public.bf_quest_progress(uid,'minigame_game','chess',day_start,day_end)=1,
    'Daily game-specific progress counts a Chess win';
  assert public.bf_quest_progress(uid,'minigame_game','blackjack',day_start,day_end)=1,
    'Daily game-specific progress counts a Blackjack win';
  assert public.bf_quest_progress(uid,'minigame_mode','chess:easy',day_start,day_end)=1,
    'Date-bounded mode progress counts wins directly from match records';
end
$test$;

rollback;
