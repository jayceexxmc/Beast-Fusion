begin;
do $$
declare
  online_user uuid:=gen_random_uuid();
  loss_user uuid:=gen_random_uuid();
  offline_user uuid:=gen_random_uuid();
  online_previous uuid;
  loss_previous uuid;
  offline_previous uuid;
  true_choice uuid:=gen_random_uuid();
  false_choice uuid:=gen_random_uuid();
  question_payload jsonb;
  question_pack jsonb;
  prepared jsonb;
  result jsonb;
  request_id uuid:=gen_random_uuid();
  xp_before integer;
begin
  insert into auth.users(id,email,raw_user_meta_data) values
    (online_user,'bible-trivia-carry-online-'||online_user||'@game.test','{"username":"BibleTriviaCarryOnline"}'),
    (loss_user,'bible-trivia-carry-loss-'||loss_user||'@game.test','{"username":"BibleTriviaCarryLoss"}'),
    (offline_user,'bible-trivia-carry-offline-'||offline_user||'@game.test','{"username":"BibleTriviaCarryOffline"}');

  insert into public.bf_bible_trivia_runs(user_id,set_id,week_start,status,score,wrong_answers,correct_streak,end_reason,ended_at,best_at)
  values(online_user,'genesis',public.bf_ranked_week_start(clock_timestamp()),'ended',119,1,6,'set_complete',clock_timestamp(),clock_timestamp())
  returning id into online_previous;
  insert into public.bf_bible_trivia_answers(user_id,set_id,question_id,run_id,is_correct)
  select online_user,'genesis','genesis-'||lpad(n::text,3,'0'),online_previous,true from generate_series(1,120) n;

  question_payload:=jsonb_build_object(
    'question_id','tf-genesis-001',
    'prompt','True or false: the sample statement is true.',
    'options',jsonb_build_array(
      jsonb_build_object('id',true_choice,'text','True'),
      jsonb_build_object('id',false_choice,'text','False')
    ),
    'correct_id',true_choice,
    'correct_answer','True',
    'reference','GEN 1:1',
    'explanation','This question is a test fixture.'
  );
  result:=public.bf_bible_trivia_start(online_user,'tf-genesis',question_payload);
  assert (result->>'score')::integer=119;
  assert (result->>'wrong_answers')::integer=1;
  assert (result->>'correct_streak')::integer=6;
  result:=public.bf_bible_trivia_answer(online_user,(result->'question'->>'id')::uuid,true_choice);
  assert (result->>'score')::integer=120;
  assert (result->>'wrong_answers')::integer=0;
  assert (result->>'correct_streak')::integer=0;
  assert exists(
    select 1 from public.bf_minigame_weekly_entries
    where game='bibletrivia' and week_start=public.bf_ranked_week_start(clock_timestamp())
      and user_id=online_user and wins=120
  );

  insert into public.bf_bible_trivia_runs(user_id,set_id,week_start,status,score,wrong_answers,correct_streak,end_reason,ended_at)
  values(loss_user,'genesis',public.bf_ranked_week_start(clock_timestamp()),'ended',75,3,0,'three_strikes',clock_timestamp())
  returning id into loss_previous;
  result:=public.bf_bible_trivia_start(loss_user,'tf-genesis',
    jsonb_set(question_payload,'{question_id}','"tf-genesis-001"'));
  assert (result->>'score')::integer=0;
  assert (result->>'wrong_answers')::integer=0;
  assert (result->>'correct_streak')::integer=0;

  insert into public.bf_bible_trivia_runs(user_id,set_id,week_start,status,score,wrong_answers,correct_streak,end_reason,ended_at,best_at)
  values(offline_user,'genesis',public.bf_ranked_week_start(clock_timestamp()),'ended',119,1,6,'set_complete',clock_timestamp(),clock_timestamp())
  returning id into offline_previous;
  insert into public.bf_bible_trivia_answers(user_id,set_id,question_id,run_id,is_correct)
  select offline_user,'genesis','genesis-'||lpad(n::text,3,'0'),offline_previous,true from generate_series(1,120) n;

  select jsonb_agg(jsonb_build_object(
    'question_id','tf-genesis-'||lpad(n::text,3,'0'),
    'prompt','True or false: the sample statement is true.',
    'options',jsonb_build_array(
      jsonb_build_object('id',true_choice,'text','True'),
      jsonb_build_object('id',false_choice,'text','False')
    ),
    'correct_id',true_choice,
    'correct_answer','True',
    'reference','GEN 1:1',
    'explanation','This question is a test fixture.'
  ) order by n) into question_pack from generate_series(1,120) n;
  prepared:=public.bf_bible_trivia_offline_prepare(offline_user,'tf-genesis',question_pack);
  assert (prepared->'state'->>'score')::integer=119;
  assert (prepared->'state'->>'wrong_answers')::integer=1;
  assert (prepared->'state'->>'correct_streak')::integer=6;

  select total_xp into xp_before from public.profiles where id=offline_user;
  result:=public.bf_bible_trivia_offline_complete(
    offline_user,(prepared->>'offline_session_id')::uuid,request_id,
    jsonb_build_object('version',1,'answered_count',120,'wrong_answers','[]'::jsonb)
  );
  assert (result->>'score')::integer=239;
  assert (result->>'wrong_answers')::integer=0;
  assert (result->>'correct_streak')::integer=0;
  assert result->>'end_reason'='set_complete';
  assert (select total_xp-xp_before=360 from public.profiles where id=offline_user);
  assert exists(
    select 1 from public.bf_minigame_weekly_entries
    where game='bibletrivia' and week_start=public.bf_ranked_week_start(clock_timestamp())
      and user_id=offline_user and wins=239
  );

  select jsonb_agg(jsonb_build_object(
    'question_id','tf-exodus-'||lpad(n::text,3,'0'),
    'prompt','True or false: the sample statement is true.',
    'options',jsonb_build_array(
      jsonb_build_object('id',true_choice,'text','True'),
      jsonb_build_object('id',false_choice,'text','False')
    ),
    'correct_id',true_choice,
    'correct_answer','True',
    'reference','EXO 1:1',
    'explanation','This question is a test fixture.'
  ) order by n) into question_pack from generate_series(1,120) n;
  prepared:=public.bf_bible_trivia_offline_prepare(offline_user,'tf-exodus',question_pack);
  assert (prepared->'state'->>'score')::integer=239;
  assert (prepared->'state'->>'wrong_answers')::integer=0;
  assert (prepared->'state'->>'correct_streak')::integer=0;
end $$;
rollback;
