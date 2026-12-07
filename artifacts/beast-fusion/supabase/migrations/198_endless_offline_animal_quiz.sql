begin;
set local lock_timeout='5s';

-- Keep existing queued twenty-question receipts compatible. New runs reuse the
-- prepared animal pool and submit a bounded summary rather than an endless log.
alter function public.bf_animal_quiz_offline_complete(uuid,uuid,uuid,jsonb) rename to bf_animal_quiz_offline_complete_legacy;
revoke all on function public.bf_animal_quiz_offline_complete_legacy(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;

create function public.bf_animal_quiz_offline_complete(
 p_user uuid,p_session uuid,p_request uuid,p_answers jsonb
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
 s public.bf_animal_quiz_offline_sessions;r public.bf_animal_quiz_runs;q public.bf_animal_quiz_questions;
 now_value timestamptz:=clock_timestamp();questions jsonb;wrongs jsonb;event jsonb;
 answer_count integer;wrong_count integer;score_value integer;reward integer;pool_size integer;
 event_turn integer;previous_turn integer:=0;slot integer;last_turn integer;last_wrong_count integer;
 selected uuid;correct_value boolean;receipt_value jsonb;last_reward integer;
 old_level integer;new_level integer;old_xp integer;result jsonb;
begin
 if jsonb_typeof(p_answers)='array' then
  return public.bf_animal_quiz_offline_complete_legacy(p_user,p_session,p_request,p_answers);
 end if;
 if p_user is null or p_session is null or p_request is null or p_answers is null
  or jsonb_typeof(p_answers) is distinct from 'object' or p_answers->>'version' is distinct from '2'
  or jsonb_typeof(p_answers->'answered_count') is distinct from 'number'
  or(p_answers->>'answered_count')!~'^[0-9]+$'
  or jsonb_typeof(p_answers->'wrong_answers') is distinct from 'array'
 then raise exception 'Invalid saved quiz summary';end if;
 answer_count:=(p_answers->>'answered_count')::integer;
 wrongs:=p_answers->'wrong_answers';wrong_count:=jsonb_array_length(wrongs);
 if wrong_count>3 or wrong_count>answer_count then raise exception 'Invalid saved mistake count';end if;
 perform pg_advisory_xact_lock(hashtextextended('animal-quiz:'||p_user,0));
 select * into s from public.bf_animal_quiz_offline_sessions where session_id=p_session and user_id=p_user for update;
 if s.session_id is null then raise exception 'Offline quiz session not found';end if;
 if s.completed_at is not null then
  if s.completion_request<>p_request then raise exception 'This offline quiz was already submitted';end if;
  return s.completion_result;
 end if;
 if s.expires_at<=now_value then raise exception 'The offline quiz session expired; no rewards were applied';end if;
 select * into r from public.bf_animal_quiz_runs where id=s.run_id and user_id=p_user for update;
 if r.id is null or r.status not in('playing','paused','revealing') then raise exception 'The prepared quiz run is no longer active';end if;
 if r.week_start<>public.bf_ranked_week_start(now_value) then raise exception 'This quiz week has ended; the offline result cannot be submitted';end if;
 pool_size:=cardinality(s.question_ids);
 perform 1 from public.bf_animal_quiz_questions where run_id=s.run_id and id=any(s.question_ids) order by id for update;
 if(select count(*) from public.bf_animal_quiz_questions where run_id=s.run_id and id=any(s.question_ids) and answered_at is null)<>pool_size
 then raise exception 'A prepared question is unavailable or already rewarded';end if;
 select jsonb_object_agg(id::text,to_jsonb(t)) into questions from public.bf_animal_quiz_questions t where run_id=s.run_id and id=any(s.question_ids);
 for event in select value from jsonb_array_elements(wrongs) loop
  if jsonb_typeof(event) is distinct from 'object' or jsonb_typeof(event->'turn') is distinct from 'number'
   or(event->>'turn')!~'^[0-9]+$' then raise exception 'Invalid saved mistake';end if;
  event_turn:=(event->>'turn')::integer;
  if event_turn<=previous_turn or event_turn>answer_count then raise exception 'Saved mistakes are not in turn order';end if;
  previous_turn:=event_turn;
  slot:=mod(event_turn-1,pool_size)+1;
  if event->>'question_id' is distinct from s.question_ids[slot]::text then raise exception 'A saved mistake does not match its prepared question';end if;
  q:=jsonb_populate_record(null::public.bf_animal_quiz_questions,questions->(s.question_ids[slot]::text));
  selected:=nullif(event->>'choice_id','null')::uuid;
  if selected=q.correct_choice or(selected is not null and not exists(select 1 from jsonb_array_elements(q.options)o where o->>'id'=selected::text))
  then raise exception 'Invalid wrong-answer choice';end if;
 end loop;
 if wrong_count=3 and previous_turn<>answer_count then raise exception 'The offline run ended after three wrong answers';end if;
 score_value:=answer_count-wrong_count;
 reward:=score_value*2+(score_value/10)*10;
 perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
 select level,total_xp into old_level,old_xp from public.profiles where id=p_user for update;
 if old_level is null then raise exception 'Player account is unavailable';end if;
 new_level:=old_level;
 if reward>0 then
  update public.profiles set total_xp=old_xp+reward,level=public.level_for_xp(old_xp+reward) where id=p_user;
  select level into new_level from public.profiles where id=p_user;
  perform public.bf_credit_coins(p_user,'animal-quiz-offline:'||s.session_id::text,'minigame',reward,
   jsonb_build_object('game','animalquiz','offline',true,'correct_answers',score_value,'account_xp',reward,'milestone_bonus',(score_value/10)*10));
 end if;
 -- At most one update per cached question, regardless of the number of turns.
 for slot in 1..pool_size loop
  if slot>answer_count then continue;end if;
  last_turn:=slot+((answer_count-slot)/pool_size)*pool_size;
  q:=jsonb_populate_record(null::public.bf_animal_quiz_questions,questions->(s.question_ids[slot]::text));
  select value into event from jsonb_array_elements(wrongs) where(value->>'turn')::integer=last_turn;
  correct_value:=not found;
  selected:=case when correct_value then q.correct_choice else nullif(event->>'choice_id','null')::uuid end;
  select count(*) into last_wrong_count from jsonb_array_elements(wrongs) where(value->>'turn')::integer<=last_turn;
  last_reward:=case when correct_value then 2+case when mod(last_turn-last_wrong_count,10)=0 then 10 else 0 end else 0 end;
  receipt_value:=jsonb_build_object('account_xp',last_reward,'coins',last_reward,
   'milestone_bonus_xp',greatest(0,last_reward-2),'milestone_bonus_coins',greatest(0,last_reward-2),
   'level_before',old_level,'level_after',new_level,'timeout',selected is null,'offline',true);
  update public.bf_animal_quiz_questions set selected_choice=selected,is_correct=correct_value,
   answered_at=now_value,receipt=receipt_value where id=q.id;
 end loop;
 update public.bf_animal_quiz_runs set status='ended',score=score_value,wrong_answers=wrong_count,
  end_reason=case when wrong_count=3 then 'three_strikes' else 'offline_complete' end,
  ended_at=now_value,best_at=case when score_value>0 then now_value else null end,
  feedback_question_id=case when answer_count=0 then null else s.question_ids[mod(answer_count-1,pool_size)+1] end,
  answered_since_resume=true where id=r.id;
 perform public.bf_animal_quiz_weekly_refresh();
 result:=public.bf_animal_quiz_state(p_user);
 update public.bf_animal_quiz_offline_sessions set completion_request=p_request,completion_result=result,completed_at=now_value where session_id=s.session_id;
 return result;
end $$;
revoke all on function public.bf_animal_quiz_offline_complete(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.bf_animal_quiz_offline_complete(uuid,uuid,uuid,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
