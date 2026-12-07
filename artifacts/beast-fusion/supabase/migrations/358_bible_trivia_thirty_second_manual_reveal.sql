-- Give Bible Trivia a full 30 seconds per answer and keep answer reveals
-- visible until a player chooses to continue.
begin;

alter table public.bf_bible_trivia_runs
  alter column paused_question_ms set default 30000;

alter table public.bf_bible_trivia_runs
  drop constraint if exists bf_bible_trivia_runs_paused_question_ms_check;

alter table public.bf_bible_trivia_runs
  add constraint bf_bible_trivia_runs_paused_question_ms_check
  check (paused_question_ms between 0 and 30000);

do $migration$
declare
  definition text;
begin
  definition := pg_get_functiondef(
    'public.bf_bible_trivia_store_question(uuid,integer,jsonb,integer)'::regprocedure
  );
  if position('p_deadline_seconds integer DEFAULT 15' in definition) = 0 then
    raise exception 'Expected Bible Trivia question deadline default was not found';
  end if;
  execute replace(
    definition,
    'p_deadline_seconds integer DEFAULT 15',
    'p_deadline_seconds integer DEFAULT 30'
  );

  definition := pg_get_functiondef('public.bf_bible_trivia_start(uuid,text,jsonb)'::regprocedure);
  if position('public.bf_bible_trivia_store_question(run_value,1,p_question,12)' in definition) = 0 then
    raise exception 'Expected Bible Trivia starting question deadline was not found';
  end if;
  execute replace(
    definition,
    'public.bf_bible_trivia_store_question(run_value,1,p_question,12)',
    'public.bf_bible_trivia_store_question(run_value,1,p_question,30)'
  );

  definition := pg_get_functiondef('public.bf_bible_trivia_advance(uuid,jsonb)'::regprocedure);
  if position('public.bf_bible_trivia_store_question(r.id,next_ordinal,p_question,12)' in definition) = 0 then
    raise exception 'Expected Bible Trivia next-question deadline was not found';
  end if;
  execute replace(
    definition,
    'public.bf_bible_trivia_store_question(r.id,next_ordinal,p_question,12)',
    'public.bf_bible_trivia_store_question(r.id,next_ordinal,p_question,30)'
  );

  definition := pg_get_functiondef('public.bf_bible_trivia_answer(uuid,uuid,uuid)'::regprocedure);
  if position('The 15-second timer has not expired yet' in definition) = 0 then
    raise exception 'Expected Bible Trivia timeout message was not found';
  end if;
  execute replace(
    definition,
    'The 15-second timer has not expired yet',
    'The 30-second timer has not expired yet'
  );

  definition := pg_get_functiondef('public.bf_bible_trivia_pause(uuid)'::regprocedure);
  if position('15000' in definition) = 0 then
    raise exception 'Expected Bible Trivia pause limit was not found';
  end if;
  execute replace(definition, '15000', '30000');
end;
$migration$;

notify pgrst, 'reload schema';
commit;
