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
  v_user uuid:=gen_random_uuid();
  v_prepared jsonb;
  v_first_batch jsonb;
  v_retry_batch jsonb;
  v_next_batch jsonb;
  v_session_id uuid;
  v_run_id uuid;
  v_first_ids uuid[];
  v_retry_ids uuid[];
begin
  insert into auth.users(id,email,raw_user_meta_data) values(
    v_user,
    'animal-quiz-prefetch-'||v_user::text||'@game.test',
    jsonb_build_object('username','QuizPrefetch'||left(v_user::text,8))
  );
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();

  v_prepared:=public.bf_animal_quiz_offline_prepare(v_user);
  v_session_id:=(v_prepared->>'offline_session_id')::uuid;
  v_run_id:=(v_prepared->>'run_id')::uuid;
  if jsonb_array_length(v_prepared->'questions')<>50
    or (select cardinality(s.question_ids) from public.bf_animal_quiz_offline_sessions s where s.session_id=v_session_id)<>50
    or (select count(*) from public.bf_animal_quiz_questions q where q.run_id=v_run_id)<>50 then
    raise exception 'The run did not save fifty questions before starting';
  end if;

  v_first_batch:=public.bf_animal_quiz_offline_extend(v_user,v_session_id,50);
  if jsonb_array_length(v_first_batch->'questions')<>20 then
    raise exception 'The first post-start batch did not load after question fifty';
  end if;
  select array_agg((batch.item->>'id')::uuid order by batch.ordinality)
    into v_first_ids
    from jsonb_array_elements(v_first_batch->'questions') with ordinality as batch(item,ordinality);

  v_retry_batch:=public.bf_animal_quiz_offline_extend(v_user,v_session_id,50);
  select array_agg((batch.item->>'id')::uuid order by batch.ordinality)
    into v_retry_ids
    from jsonb_array_elements(v_retry_batch->'questions') with ordinality as batch(item,ordinality);
  if v_retry_ids is distinct from v_first_ids
    or (select cardinality(s.question_ids) from public.bf_animal_quiz_offline_sessions s where s.session_id=v_session_id)<>70
    or (select count(*) from public.bf_animal_quiz_questions q where q.run_id=v_run_id)<>70 then
    raise exception 'Retrying the fifty-question boundary did not replay the saved batch';
  end if;

  v_next_batch:=public.bf_animal_quiz_offline_extend(v_user,v_session_id,70);
  if jsonb_array_length(v_next_batch->'questions')<>20
    or (select cardinality(s.question_ids) from public.bf_animal_quiz_offline_sessions s where s.session_id=v_session_id)<>90 then
    raise exception 'Question loading did not continue after the first fifty-question batch';
  end if;

  raise notice 'PASS: fifty questions are prepared before the timer starts, and extension retries remain stable.';
end
$test$;

rollback;
