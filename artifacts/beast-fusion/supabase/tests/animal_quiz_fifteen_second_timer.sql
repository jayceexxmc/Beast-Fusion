begin;
do $test$
declare
 u uuid:=gen_random_uuid();
 v_run uuid;
 q public.bf_animal_quiz_questions;
 seconds_left numeric;
 make_definition text;
 resume_definition text;
 answer_definition text;
 state_value jsonb;
begin
 assert current_database()='beast_fusion_test','Use the disposable test database';
 select pg_get_functiondef('public.bf_animal_quiz_make_question(uuid,boolean)'::regprocedure)
  into make_definition;
 select pg_get_functiondef('public.bf_animal_quiz_resume(uuid)'::regprocedure)
  into resume_definition;
 select pg_get_functiondef('public.bf_animal_quiz_answer(uuid,uuid,uuid)'::regprocedure)
  into answer_definition;
 assert position('interval ''15 seconds''' in make_definition)>0;
 assert position('interval ''12 seconds''' in make_definition)=0;
 assert position('interval ''15 seconds''' in resume_definition)>0;
 assert position('interval ''12 seconds''' in resume_definition)=0;
 assert position('The fifteen-second timer has not expired yet' in answer_definition)>0;

 insert into auth.users(id,email,raw_user_meta_data) values
  (u,'quiz-timer-'||u||'@example.test',jsonb_build_object('username','Timer'||left(u::text,8)));
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.initialize_profile();
 state_value:=public.bf_animal_quiz_start(u);
 assert state_value->>'status'='playing';
 select id into v_run from public.bf_animal_quiz_runs where user_id=u and status='playing';
 select * into q from public.bf_animal_quiz_questions
  where run_id=v_run and answered_at is null and skipped_at is null order by ordinal desc limit 1;
 seconds_left:=extract(epoch from q.deadline_at-clock_timestamp());
 assert seconds_left between 14 and 15,'New online questions receive a 15-second deadline';

 state_value:=public.bf_animal_quiz_pause(u);
 assert state_value->>'status'='paused';
 state_value:=public.bf_animal_quiz_resume(u);
 assert state_value->>'status'='playing';
 select * into q from public.bf_animal_quiz_questions
  where run_id=v_run and answered_at is null and skipped_at is null order by ordinal desc limit 1;
 seconds_left:=extract(epoch from q.deadline_at-clock_timestamp());
 assert seconds_left between 14 and 15,'Resumed questions receive a 15-second deadline';

 raise notice 'PASS online and resumed Animal Art Quiz questions use 15-second deadlines.';
end
$test$;
rollback;
