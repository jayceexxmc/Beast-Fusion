-- Disposable database only; no live players or rewards.
begin;
do $test$
declare u uuid:=gen_random_uuid();v_run uuid;q public.bf_animal_quiz_questions;
 s jsonb;i integer;old_score integer;old_coins bigint;old_xp integer;
begin
 assert current_database()='beast_fusion_test','Use the disposable test database';
 insert into auth.users(id,email,raw_user_meta_data) values
  (u,'quiz-pause-'||u||'@example.test',jsonb_build_object('username','Pause'||left(u::text,8)));
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.initialize_profile();
 perform public.bf_animal_quiz_start(u);
 select id into v_run from public.bf_animal_quiz_runs where user_id=u and status='playing';
 assert v_run is not null;

 -- The old rule ended a run on its third consecutive pause. Exercise more
 -- cycles than that, with both playing and revealing/answered states.
 for i in 1..8 loop
  if i>4 then
   select * into q from public.bf_animal_quiz_questions where run_id=v_run
    and answered_at is null and skipped_at is null order by ordinal desc limit 1;
   perform public.bf_animal_quiz_answer(u,q.id,q.correct_choice);
  end if;
  s:=public.bf_animal_quiz_pause(u);
  assert s->>'status'='paused',s::text;
  assert (select not manipulation_flag and end_reason is null and pause_sequence=0
   from public.bf_animal_quiz_runs where id=v_run),'Pauses never flag or end a run';
  assert (select count(*)=1 from public.bf_animal_quiz_questions where run_id=v_run
   and answered_at is null and skipped_at is null),'One paused question is retained';
  old_score:=(select pause_total from public.bf_animal_quiz_runs where id=v_run);
  perform public.bf_animal_quiz_pause(u);
  assert (select pause_total=old_score from public.bf_animal_quiz_runs where id=v_run),
   'Repeated pause while already paused is harmless';
  s:=public.bf_animal_quiz_resume(u);
  assert s->>'status'='playing',s::text;
 end loop;
 assert (select score=4 and pause_total=8 from public.bf_animal_quiz_runs where id=v_run);

 -- Already-answered questions still cannot grant their rewards again.
 select * into q from public.bf_animal_quiz_questions where run_id=v_run
  and answered_at is not null and is_correct order by ordinal limit 1;
 select balance into old_coins from public.bf_wallets where user_id=u;
 select total_xp into old_xp from public.profiles where id=u;
 perform public.bf_animal_quiz_answer(u,q.id,q.correct_choice);
 assert (select score=4 from public.bf_animal_quiz_runs where id=v_run);
 assert (select balance=old_coins from public.bf_wallets where user_id=u);
 assert (select total_xp=old_xp from public.profiles where id=u);

 -- Removing the pause heuristic does not remove timeouts or three strikes.
 for i in 1..3 loop
  update public.bf_animal_quiz_questions set deadline_at=clock_timestamp()-interval '1 second'
   where run_id=v_run and answered_at is null and skipped_at is null;
  s:=public.bf_animal_quiz_pause(u);
  if i<3 then
   assert s->>'status'='paused',s::text;
   perform public.bf_animal_quiz_resume(u);
  else
   assert s->>'status'='ended' and s->>'end_reason'='three_strikes',s::text;
  end if;
 end loop;
 perform public.bf_animal_quiz_start(u);
 update public.bf_animal_quiz_runs set week_start=week_start-7
  where user_id=u and status='playing';
 s:=public.bf_animal_quiz_pause(u);
 assert s->>'status'='ended' and s->>'end_reason'='week_closed',s::text;
 assert not has_function_privilege('authenticated','public.bf_animal_quiz_pause(uuid)','execute');
 assert has_function_privilege('service_role','public.bf_animal_quiz_pause(uuid)','execute');
 raise notice 'PASS unlimited quiz pauses, rapid resume/answer/pause, repeated-pause safety, reward replay protection, three strikes, week closure and API permissions.';
end $test$;
rollback;
