begin;

-- An answer retry after the server has already recorded the question is
-- idempotent, including while the client is still showing reveal feedback.
create or replace function public.bf_animal_quiz_answer(p_user uuid,p_question uuid,p_choice uuid default null)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_animal_quiz_runs;q public.bf_animal_quiz_questions;
 now_value timestamptz:=clock_timestamp();choice_value uuid;correct_value boolean;
 old_level integer;new_level integer;new_total integer;receipt_value jsonb;
begin
 if p_user is null then raise exception 'Sign in to play the Animal Art Quiz';end if;
 perform pg_advisory_xact_lock(hashtextextended('animal-quiz:'||p_user,0));
 select * into r from public.bf_animal_quiz_runs where user_id=p_user
  and status in('playing','paused','revealing','ended') order by started_at desc limit 1 for update;
 if r.id is null then raise exception 'No Animal Art Quiz run is active';end if;
 if r.status='ended' then return public.bf_animal_quiz_state(p_user);end if;
 if r.week_start<>public.bf_ranked_week_start(now_value) then
  update public.bf_animal_quiz_runs set status='ended',end_reason='week_closed',
   ended_at=now_value,feedback_question_id=null where id=r.id;
  return public.bf_animal_quiz_state(p_user);
 end if;
 select * into q from public.bf_animal_quiz_questions
  where id=p_question and run_id=r.id for update;
 if q.id is null then raise exception 'That quiz question is not part of your run';end if;
 if q.answered_at is not null then return public.bf_animal_quiz_state(p_user);end if;
 if q.skipped_at is not null then raise exception 'That question was skipped';end if;
 if r.status<>'playing' then raise exception 'Wait for the current feedback before answering again';end if;
 if q.deadline_at>now_value and p_choice is null then raise exception 'The seven-second timer has not expired yet';end if;
 if q.deadline_at>now_value and p_choice is not null and not exists(
  select 1 from jsonb_array_elements(q.options) option where option->>'id'=p_choice::text
 ) then raise exception 'Choose one of the four displayed animals';end if;
 choice_value:=case when q.deadline_at<=now_value then null else p_choice end;
 correct_value:=choice_value is not null and choice_value=q.correct_choice and q.deadline_at>now_value;
 receipt_value:=jsonb_build_object('account_xp',0,'coins',0,'level_before',null,'level_after',null,
  'timeout',q.deadline_at<=now_value);
 if correct_value then
  perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
  select level,total_xp+10 into old_level,new_total from public.profiles where id=p_user for update;
  if old_level is null then raise exception 'Player account is unavailable';end if;
  new_level:=public.level_for_xp(new_total);
  update public.profiles set total_xp=new_total,level=new_level where id=p_user;
  perform public.bf_credit_coins(p_user,'animal-quiz:'||q.id::text,'minigame',10,
   jsonb_build_object('game','animalquiz','question_id',q.id,'account_xp',10));
  receipt_value:=jsonb_build_object('account_xp',10,'coins',10,
   'level_before',old_level,'level_after',new_level,'timeout',false);
 end if;
 update public.bf_animal_quiz_questions set answered_at=now_value,selected_choice=choice_value,
  is_correct=correct_value,receipt=receipt_value where id=q.id;
 update public.bf_animal_quiz_runs set score=score+case when correct_value then 1 else 0 end,
  wrong_answers=wrong_answers+case when correct_value then 0 else 1 end,
  best_at=case when correct_value then now_value else best_at end,
  answered_since_resume=true,pause_sequence=0,
  feedback_question_id=q.id,
  status=case when not correct_value and wrong_answers+1>=3 then 'ended' else 'revealing' end,
  end_reason=case when not correct_value and wrong_answers+1>=3 then 'three_strikes' else null end,
  ended_at=case when not correct_value and wrong_answers+1>=3 then now_value else null end
 where id=r.id;
 return public.bf_animal_quiz_state(p_user);
end $$;

revoke all on function public.bf_animal_quiz_answer(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.bf_animal_quiz_answer(uuid,uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
