begin;
do $$
declare
  player_id uuid:=gen_random_uuid();
  run_id uuid;
  question_row uuid;
  correct_choice uuid:=gen_random_uuid();
  wrong_choice uuid:=gen_random_uuid();
  payload jsonb;
begin
  assert (select count(*)=12 from public.bf_bible_trivia_sets);
  assert (select count(*)=6 from public.bf_bible_trivia_sets where id like 'tf-%' and total_questions=120);

  insert into auth.users(id,email,raw_user_meta_data)
  values(player_id,'bible-trivia-tf-'||player_id||'@game.test','{"username":"BibleTriviaTrueFalse"}');
  insert into public.bf_bible_trivia_runs(user_id,set_id,week_start,status)
  values(player_id,'tf-genesis',public.bf_ranked_week_start(clock_timestamp()),'playing')
  returning id into run_id;

  payload:=jsonb_build_object(
    'question_id','tf-genesis-001',
    'prompt','True or false: This sample statement is true.',
    'options',jsonb_build_array(
      jsonb_build_object('id',correct_choice,'text','True'),
      jsonb_build_object('id',wrong_choice,'text','False')
    ),
    'correct_id',correct_choice,
    'correct_answer','True',
    'reference','GEN 1:1',
    'explanation','The two-choice format is accepted for True or False sets.'
  );
  question_row:=public.bf_bible_trivia_store_question(run_id,1,payload,30);
  assert exists(
    select 1 from public.bf_bible_trivia_run_questions q
    where q.id=question_row and jsonb_array_length(q.payload->'options')=2
      and q.question_id='tf-genesis-001'
  );
end $$;
rollback;
