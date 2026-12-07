begin;
do $$
declare
 bible_user uuid:=gen_random_uuid();
 bible_online_user uuid:=gen_random_uuid();
 animal_offline_user uuid:=gen_random_uuid();
 animal_online_user uuid:=gen_random_uuid();
 true_choice uuid:=gen_random_uuid();
 false_choice uuid:=gen_random_uuid();
 question_payload jsonb;
 question_pack jsonb;
 prepared jsonb;
 result jsonb;
 repeated_result jsonb;
 request_id uuid:=gen_random_uuid();
 run_value uuid;
 question_id uuid;
 animal_question_id uuid;
 animal_choice uuid;
 xp_before integer;
 expected_cosmetic uuid;
 weekly_score integer;
begin
 insert into auth.users(id,email,raw_user_meta_data) values
  (bible_user,'bible-trivia-replay-'||bible_user||'@game.test','{"username":"BibleTriviaReplay"}'),
  (bible_online_user,'bible-trivia-scale-'||bible_online_user||'@game.test','{"username":"BibleTriviaScale"}'),
  (animal_offline_user,'animal-trivia-scale-offline-'||animal_offline_user||'@game.test','{"username":"AnimalTriviaOffline"}'),
  (animal_online_user,'animal-trivia-scale-online-'||animal_online_user||'@game.test','{"username":"AnimalTriviaOnline"}');

 question_payload:=jsonb_build_object(
  'question_id','tf-genesis-001',
  'prompt','“A fixture question?” (Book of Genesis)'||E'\nAnswered by\n“True”',
  'options',jsonb_build_array(
   jsonb_build_object('id',true_choice,'text','True'),
   jsonb_build_object('id',false_choice,'text','False')
  ),
  'correct_id',true_choice,
  'correct_answer','True',
  'reference','GEN 1:1',
  'explanation','This question is a test fixture.'
 );
 select jsonb_agg(jsonb_build_object(
  'question_id','tf-genesis-'||lpad(n::text,3,'0'),
  'prompt','“A fixture question?” (Book of Genesis)'||E'\nAnswered by\n“True”',
  'options',jsonb_build_array(
   jsonb_build_object('id',true_choice,'text','True'),
   jsonb_build_object('id',false_choice,'text','False')
  ),
  'correct_id',true_choice,
  'correct_answer','True',
  'reference','GEN 1:1',
  'explanation','This question is a test fixture.'
 ) order by n) into question_pack from generate_series(1,120) n;

 select total_xp into xp_before from public.profiles where id=bible_user;
 prepared:=public.bf_bible_trivia_offline_prepare(bible_user,'tf-genesis',question_pack);
 result:=public.bf_bible_trivia_offline_complete(
  bible_user,(prepared->>'offline_session_id')::uuid,request_id,
  jsonb_build_object('version',1,'answered_count',120,'wrong_answers','[]'::jsonb)
 );
 assert result->>'end_reason'='set_complete';
 assert (result->>'score')::integer=120;
 assert (select total_xp-xp_before=7620 from public.profiles where id=bible_user);
 assert result->'feedback'->'receipt'->'completion_reward'->>'name' is not null;
 expected_cosmetic:=(result->'feedback'->'receipt'->'completion_reward'->>'id')::uuid;
 assert exists(select 1 from public.bf_cosmetic_items where id=expected_cosmetic and user_id=bible_user);
 assert (select count(*)=1 from public.bf_bible_trivia_set_cosmetic_rewards
  where user_id=bible_user and set_id='tf-genesis');

 repeated_result:=public.bf_bible_trivia_offline_complete(
  bible_user,(prepared->>'offline_session_id')::uuid,request_id,
  jsonb_build_object('version',1,'answered_count',120,'wrong_answers','[]'::jsonb)
 );
 assert repeated_result=result;
 assert (select total_xp-xp_before=7620 from public.profiles where id=bible_user);

 prepared:=public.bf_bible_trivia_offline_prepare(bible_user,'tf-genesis',question_pack);
 assert (select question_count=120 from public.bf_bible_trivia_runs where id=(prepared->>'run_id')::uuid);
 select total_xp into xp_before from public.profiles where id=bible_user;
 result:=public.bf_bible_trivia_offline_complete(
  bible_user,(prepared->>'offline_session_id')::uuid,gen_random_uuid(),
  jsonb_build_object('version',1,'answered_count',120,'wrong_answers','[]'::jsonb)
 );
 assert result->>'end_reason'='set_complete';
 assert (result->'feedback'->'receipt'->'completion_reward')='null'::jsonb;
  assert (select total_xp-xp_before=22020 from public.profiles where id=bible_user);
 assert (select count(*)=1 from public.bf_bible_trivia_set_cosmetic_rewards
  where user_id=bible_user and set_id='tf-genesis');
  assert (result->>'score')::integer=240;

 select total_xp into xp_before from public.profiles where id=bible_user;
 select wins into weekly_score from public.bf_minigame_weekly_entries
  where user_id=bible_user and game='bibletrivia' order by week_start desc limit 1;
  assert weekly_score=240;
 result:=public.bf_bible_trivia_start(bible_user,'tf-genesis',question_payload);
 question_id:=(result->'question'->>'id')::uuid;
 result:=public.bf_bible_trivia_answer(bible_user,question_id,true_choice);
  assert (result->>'score')::integer=241;
  assert (result->'feedback'->'receipt'->>'account_xp')::integer=243;
  assert (select total_xp-xp_before=243 from public.profiles where id=bible_user);
  assert (select wins=weekly_score+1 from public.bf_minigame_weekly_entries
  where user_id=bible_user and game='bibletrivia' order by week_start desc limit 1);

 result:=public.bf_bible_trivia_start(bible_online_user,'tf-genesis',question_payload);
 question_id:=(result->'question'->>'id')::uuid;
 result:=public.bf_bible_trivia_answer(bible_online_user,question_id,true_choice);
 assert (result->'feedback'->'receipt'->>'account_xp')::integer=3;
 assert (result->>'score')::integer=1;
 result:=public.bf_bible_trivia_advance(bible_online_user,jsonb_set(question_payload,'{question_id}','"tf-genesis-002"'));
 question_id:=(result->'question'->>'id')::uuid;
 result:=public.bf_bible_trivia_answer(bible_online_user,question_id,true_choice);
 assert (result->'feedback'->'receipt'->>'account_xp')::integer=4;
 assert (result->>'score')::integer=2;

 select total_xp into xp_before from public.profiles where id=animal_offline_user;
 prepared:=public.bf_animal_quiz_offline_prepare(animal_offline_user);
 result:=public.bf_animal_quiz_offline_complete(
  animal_offline_user,(prepared->>'offline_session_id')::uuid,gen_random_uuid(),
  jsonb_build_object('version','2','answered_count',20,'wrong_answers','[]'::jsonb)
 );
 assert (select total_xp-xp_before=370 from public.profiles where id=animal_offline_user);
 assert (result->'feedback'->'receipt'->>'account_xp')::integer=32;

 select total_xp into xp_before from public.profiles where id=animal_online_user;
 result:=public.bf_animal_quiz_start(animal_online_user);
 run_value:=(result->'run'->>'id')::uuid;
 select q.id,q.correct_choice into animal_question_id,animal_choice
  from public.bf_animal_quiz_questions q where q.run_id=run_value order by q.ordinal desc limit 1;
 result:=public.bf_animal_quiz_answer(animal_online_user,animal_question_id,animal_choice);
 assert (result->'feedback'->'receipt'->>'account_xp')::integer=3;
 assert (select total_xp-xp_before=3 from public.profiles where id=animal_online_user);
end $$;
rollback;
