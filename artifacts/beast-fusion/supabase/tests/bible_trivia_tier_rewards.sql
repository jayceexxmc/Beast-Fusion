begin;
do $$
declare
 normal_online_user uuid:=gen_random_uuid();
 hard_online_user uuid:=gen_random_uuid();
 normal_offline_user uuid:=gen_random_uuid();
 hard_offline_user uuid:=gen_random_uuid();
 correct_choice uuid:=gen_random_uuid();
 distractor_one uuid:=gen_random_uuid();
 distractor_two uuid:=gen_random_uuid();
 distractor_three uuid:=gen_random_uuid();
 hard_false_choice uuid:=gen_random_uuid();
 normal_payload jsonb;
 hard_payload jsonb;
 normal_pack jsonb;
 hard_pack jsonb;
 prepared jsonb;
 result jsonb;
 question_id uuid;
 xp_before integer;
 normal_multiplier integer;
 hard_multiplier integer;
begin
 insert into auth.users(id,email,raw_user_meta_data) values
  (normal_online_user,'bible-trivia-normal-online-'||normal_online_user||'@game.test','{"username":"NormalOnline"}'),
  (hard_online_user,'bible-trivia-hard-online-'||hard_online_user||'@game.test','{"username":"HardOnline"}'),
  (normal_offline_user,'bible-trivia-normal-offline-'||normal_offline_user||'@game.test','{"username":"NormalOffline"}'),
  (hard_offline_user,'bible-trivia-hard-offline-'||hard_offline_user||'@game.test','{"username":"HardOffline"}');

 select case when coalesce(public.bf_user_reward_bonus_active(normal_online_user,clock_timestamp()),false) then 2 else 1 end
  into normal_multiplier;
 select case when coalesce(public.bf_user_reward_bonus_active(hard_online_user,clock_timestamp()),false) then 2 else 1 end
  into hard_multiplier;
 assert (select count(*)=5 from public.bf_bible_trivia_sets where difficulty='normal');
 assert (select count(*)=15 from public.bf_bible_trivia_sets where difficulty='hard');

 normal_payload:=jsonb_build_object(
  'question_id','normal-jesus-001',
  'prompt','Who is Jesus’ mother? (Book of Luke)',
  'options',jsonb_build_array(
   jsonb_build_object('id',correct_choice,'text','Mary'),
   jsonb_build_object('id',distractor_one,'text','Martha'),
   jsonb_build_object('id',distractor_two,'text','Esther'),
   jsonb_build_object('id',distractor_three,'text','Ruth')
  ),
  'correct_id',correct_choice,'correct_answer','Mary',
  'reference','LUK 1:30-31','explanation','The angel told Mary she would give birth to Jesus.'
 );
 hard_payload:=jsonb_build_object(
  'question_id','tf-genesis-001',
  'prompt','A fixture question. (Book of Genesis)'||E'\nAnswered by\n“True”',
  'options',jsonb_build_array(
   jsonb_build_object('id',correct_choice,'text','True'),
   jsonb_build_object('id',hard_false_choice,'text','False')
  ),
  'correct_id',correct_choice,'correct_answer','True',
  'reference','GEN 1:1','explanation','This question is a test fixture.'
 );

 select jsonb_agg(jsonb_build_object(
  'question_id','normal-jesus-'||lpad(n::text,3,'0'),
  'prompt','A simple normal-tier fixture question. (Book of Luke)',
  'options',jsonb_build_array(
   jsonb_build_object('id',correct_choice,'text','Mary'),
   jsonb_build_object('id',distractor_one,'text','Martha'),
   jsonb_build_object('id',distractor_two,'text','Esther'),
   jsonb_build_object('id',distractor_three,'text','Ruth')
  ),
  'correct_id',correct_choice,'correct_answer','Mary',
  'reference','LUK 1:30-31','explanation','The angel told Mary she would give birth to Jesus.'
 ) order by n) into normal_pack from generate_series(1,120) n;

 select jsonb_agg(jsonb_build_object(
  'question_id','tf-genesis-'||lpad(n::text,3,'0'),
  'prompt','A fixture question. (Book of Genesis)'||E'\nAnswered by\n“True”',
  'options',jsonb_build_array(
   jsonb_build_object('id',correct_choice,'text','True'),
   jsonb_build_object('id',hard_false_choice,'text','False')
  ),
  'correct_id',correct_choice,'correct_answer','True',
  'reference','GEN 1:1','explanation','This question is a test fixture.'
 ) order by n) into hard_pack from generate_series(1,120) n;

 result:=public.bf_bible_trivia_start(normal_online_user,'normal-jesus',normal_payload);
 question_id:=(result->'question'->>'id')::uuid;
 result:=public.bf_bible_trivia_answer(normal_online_user,question_id,correct_choice);
 assert (result->'feedback'->'receipt'->>'account_xp')::integer=3;
 assert (result->'feedback'->'receipt'->>'coins')::integer=3;
 assert (select amount=3*normal_multiplier from public.bf_coin_events
  where user_id=normal_online_user and event_key='bible-trivia:'||question_id::text);

 result:=public.bf_bible_trivia_start(hard_online_user,'tf-genesis',hard_payload);
 question_id:=(result->'question'->>'id')::uuid;
 result:=public.bf_bible_trivia_answer(hard_online_user,question_id,correct_choice);
 assert (result->'feedback'->'receipt'->>'account_xp')::integer=6;
 assert (result->'feedback'->'receipt'->>'coins')::integer=6;
 assert (select amount=6*hard_multiplier from public.bf_coin_events
  where user_id=hard_online_user and event_key='bible-trivia:'||question_id::text);

 select total_xp into xp_before from public.profiles where id=normal_offline_user;
 prepared:=public.bf_bible_trivia_offline_prepare(normal_offline_user,'normal-jesus',normal_pack);
 result:=public.bf_bible_trivia_offline_complete(
  normal_offline_user,(prepared->>'offline_session_id')::uuid,gen_random_uuid(),
  jsonb_build_object('version',1,'answered_count',120,'wrong_answers','[]'::jsonb)
 );
 assert (result->>'score')::integer=120;
 assert (select total_xp-xp_before=7620*normal_multiplier from public.profiles where id=normal_offline_user);
 assert (result->'feedback'->'receipt'->>'account_xp')::integer=132;
 assert (result->'feedback'->'receipt'->>'milestone_bonus_xp')::integer=10;
 assert (select amount=7620*normal_multiplier from public.bf_coin_events
  where user_id=normal_offline_user and event_key='bible-trivia-offline:'||(prepared->>'offline_session_id'));

 select total_xp into xp_before from public.profiles where id=hard_offline_user;
 prepared:=public.bf_bible_trivia_offline_prepare(hard_offline_user,'tf-genesis',hard_pack);
 result:=public.bf_bible_trivia_offline_complete(
  hard_offline_user,(prepared->>'offline_session_id')::uuid,gen_random_uuid(),
  jsonb_build_object('version',1,'answered_count',120,'wrong_answers','[]'::jsonb)
 );
 assert (result->>'score')::integer=120;
 assert (select total_xp-xp_before=15240*hard_multiplier from public.profiles where id=hard_offline_user);
 assert (result->'feedback'->'receipt'->>'account_xp')::integer=264;
 assert (result->'feedback'->'receipt'->>'milestone_bonus_xp')::integer=20;
 assert (select amount=15240*hard_multiplier from public.bf_coin_events
  where user_id=hard_offline_user and event_key='bible-trivia-offline:'||(prepared->>'offline_session_id'));
end $$;
rollback;
