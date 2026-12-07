\set ON_ERROR_STOP on
begin;
set local statement_timeout='60s';

do $guard$
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable database required';
  end if;
end
$guard$;

do $test$
declare
  u uuid:=gen_random_uuid();
  small_pool_user uuid:=gen_random_uuid();
  prepared jsonb;
  result jsonb;
  retry jsonb;
  first_ids uuid[];
  retry_ids uuid[];
  first_session uuid;
  second_session uuid;
  first_run uuid;
  second_run uuid;
begin
  insert into auth.users(id,email,raw_user_meta_data) values
    (u,'quiz-batch-recovery-'||u::text||'@game.test',
      jsonb_build_object('username','QuizBatch'||left(u::text,8))),
    (small_pool_user,'quiz-small-pool-'||small_pool_user::text||'@game.test',
      jsonb_build_object('username','QuizPool'||left(small_pool_user::text,8)));

  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.initialize_profile();
  prepared:=public.bf_animal_quiz_offline_prepare(u);
  first_session:=(prepared->>'offline_session_id')::uuid;
  first_run:=(prepared->>'run_id')::uuid;

  result:=public.bf_animal_quiz_offline_extend(u,first_session,20);
  if jsonb_array_length(result->'questions')<>20 then
    raise exception 'A fresh question batch did not return twenty questions';
  end if;
  select array_agg((item->>'id')::uuid order by ordinality)
    into first_ids
    from jsonb_array_elements(result->'questions') with ordinality as batch(item,ordinality);

  retry:=public.bf_animal_quiz_offline_extend(u,first_session,20);
  select array_agg((item->>'id')::uuid order by ordinality)
    into retry_ids
    from jsonb_array_elements(retry->'questions') with ordinality as batch(item,ordinality);
  if retry_ids is distinct from first_ids
    or (select cardinality(question_ids) from public.bf_animal_quiz_offline_sessions
        where session_id=first_session)<>40
    or (select count(*) from public.bf_animal_quiz_questions where run_id=first_run)<>40 then
    raise exception 'Retrying a completed extension did not return the same saved batch';
  end if;

  perform set_config('request.jwt.claim.sub',small_pool_user::text,true);
  perform public.initialize_profile();
  prepared:=public.bf_animal_quiz_offline_prepare(small_pool_user);
  second_session:=(prepared->>'offline_session_id')::uuid;
  second_run:=(prepared->>'run_id')::uuid;

  execute $stub$
    create or replace function public.bf_animal_quiz_make_question(
      p_run uuid, p_paused boolean default false
    ) returns uuid
    language plpgsql security definer set search_path=public,pg_temp as $function$
    begin
      raise exception 'Not enough active animal cards to build a four-choice question';
    end
    $function$
  $stub$;

  result:=public.bf_animal_quiz_offline_extend(small_pool_user,second_session,20);
  if result->>'status'<>'insufficient_pool'
    or result ? 'questions'
    or (select cardinality(question_ids) from public.bf_animal_quiz_offline_sessions
        where session_id=second_session)<>20
    or (select count(*) from public.bf_animal_quiz_questions where run_id=second_run)<>20 then
    raise exception 'A too-small question pool did not return a safe, non-mutating result';
  end if;

  raise notice 'PASS: lost extension responses replay the identical saved set; insufficient pools return a non-mutating status.';
end
$test$;

rollback;
