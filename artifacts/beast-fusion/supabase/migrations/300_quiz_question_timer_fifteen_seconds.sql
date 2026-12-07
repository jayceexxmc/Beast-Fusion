-- Give Animal Art Quiz and Bible Trivia questions 15 seconds in online and
-- offline play, keeping server-owned deadlines and pause/resume state aligned.
begin;

alter table public.bf_bible_trivia_runs
  alter column paused_question_ms set default 15000;

alter table public.bf_bible_trivia_runs
  drop constraint if exists bf_bible_trivia_runs_paused_question_ms_check;

alter table public.bf_bible_trivia_runs
  add constraint bf_bible_trivia_runs_paused_question_ms_check
  check (paused_question_ms between 0 and 15000);

do $migration$
declare
  definition text;
begin
  definition := pg_get_functiondef('public.bf_animal_quiz_answer(uuid,uuid,uuid)'::regprocedure);
  if position('The twelve-second timer has not expired yet' in definition) = 0 then
    raise exception 'Expected Animal Art Quiz timeout message was not found';
  end if;
  execute replace(definition, 'The twelve-second timer has not expired yet', 'The fifteen-second timer has not expired yet');

  definition := pg_get_functiondef('public.bf_animal_quiz_make_question(uuid,boolean)'::regprocedure);
  if position('interval ''12 seconds''' in definition) = 0 then
    raise exception 'Expected Animal Art Quiz question deadline was not found';
  end if;
  execute replace(definition, 'interval ''12 seconds''', 'interval ''15 seconds''');

  definition := pg_get_functiondef('public.bf_animal_quiz_resume(uuid)'::regprocedure);
  if position('interval ''12 seconds''' in definition) = 0 then
    raise exception 'Expected Animal Art Quiz resume deadline was not found';
  end if;
  execute replace(definition, 'interval ''12 seconds''', 'interval ''15 seconds''');

  definition := pg_get_functiondef('public.bf_bible_trivia_answer(uuid,uuid,uuid)'::regprocedure);
  if position('The 12-second timer has not expired yet' in definition) = 0 then
    raise exception 'Expected Bible Trivia timeout message was not found';
  end if;
  execute replace(definition, 'The 12-second timer has not expired yet', 'The 15-second timer has not expired yet');

  definition := pg_get_functiondef('public.bf_bible_trivia_pause(uuid)'::regprocedure);
  if position('12000' in definition) = 0 then
    raise exception 'Expected Bible Trivia pause limit was not found';
  end if;
  execute replace(definition, '12000', '15000');

  definition := pg_get_functiondef('public.bf_bible_trivia_store_question(uuid,integer,jsonb,integer)'::regprocedure);
  if position('p_deadline_seconds integer DEFAULT 12' in definition) = 0 then
    raise exception 'Expected Bible Trivia question deadline default was not found';
  end if;
  execute replace(definition, 'p_deadline_seconds integer DEFAULT 12', 'p_deadline_seconds integer DEFAULT 15');
end;
$migration$;

commit;
