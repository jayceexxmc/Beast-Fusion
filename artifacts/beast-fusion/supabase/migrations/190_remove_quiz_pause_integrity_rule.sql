begin;
set local lock_timeout='5s';

-- Pausing is not evidence of manipulation. Preserve ordinary timeout handling,
-- week boundaries, question replacement, locking, and existing reward receipts.
create or replace function public.bf_animal_quiz_pause(p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_animal_quiz_runs;q public.bf_animal_quiz_questions;
 now_value timestamptz:=clock_timestamp();
begin
 if p_user is null then raise exception 'Sign in to pause the Animal Art Quiz';end if;
 perform pg_advisory_xact_lock(hashtextextended('animal-quiz:'||p_user,0));
 select * into r from public.bf_animal_quiz_runs where user_id=p_user
  and status in('playing','revealing','paused','ended') order by started_at desc limit 1 for update;
 if r.id is null then raise exception 'No Animal Art Quiz run is active';end if;
 if r.status in('paused','ended') then return public.bf_animal_quiz_state(p_user);end if;
 if r.week_start<>public.bf_ranked_week_start(now_value) then
  update public.bf_animal_quiz_runs set status='ended',end_reason='week_closed',
   ended_at=now_value,feedback_question_id=null where id=r.id;
  return public.bf_animal_quiz_state(p_user);
 end if;
 if r.status='playing' then
  select * into q from public.bf_animal_quiz_questions where run_id=r.id
   and answered_at is null and skipped_at is null order by ordinal desc limit 1 for update;
  if q.id is not null and q.deadline_at<=now_value then
   perform public.bf_animal_quiz_answer(p_user,q.id,null);
   select * into r from public.bf_animal_quiz_runs where id=r.id for update;
   if r.status='ended' then return public.bf_animal_quiz_state(p_user);end if;
  end if;
 end if;
 if r.status='playing' then
  update public.bf_animal_quiz_questions set skipped_at=now_value,deadline_at=null
   where run_id=r.id and answered_at is null and skipped_at is null;
 end if;
 update public.bf_animal_quiz_runs set status='paused',pause_sequence=0,
  pause_total=pause_total+1,feedback_question_id=null where id=r.id;
 perform public.bf_animal_quiz_make_question(r.id,true);
 return public.bf_animal_quiz_state(p_user);
end $$;
revoke all on function public.bf_animal_quiz_pause(uuid) from public,anon,authenticated;
grant execute on function public.bf_animal_quiz_pause(uuid) to service_role;
notify pgrst,'reload schema';
commit;
