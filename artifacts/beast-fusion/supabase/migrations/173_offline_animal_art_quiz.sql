begin;

alter table public.bf_animal_quiz_runs
 drop constraint if exists bf_animal_quiz_runs_end_reason_check;
alter table public.bf_animal_quiz_runs
 add constraint bf_animal_quiz_runs_end_reason_check
 check(end_reason in('three_strikes','pause_flag','browser_left','week_closed','offline_complete'));

create table public.bf_animal_quiz_offline_sessions(
 session_id uuid primary key default gen_random_uuid(),
 run_id uuid not null unique references public.bf_animal_quiz_runs(id) on delete cascade,
 user_id uuid not null references public.profiles(id) on delete cascade,
 question_ids uuid[] not null check(cardinality(question_ids)>0),
 expires_at timestamptz not null,
 completion_request uuid,
 completion_result jsonb,
 completed_at timestamptz,
 created_at timestamptz not null default clock_timestamp(),
 check((completed_at is null)=(completion_request is null)),
 check((completed_at is null)=(completion_result is null))
);
create index bf_animal_quiz_offline_user on public.bf_animal_quiz_offline_sessions(user_id,expires_at);
alter table public.bf_animal_quiz_offline_sessions enable row level security;
revoke all on public.bf_animal_quiz_offline_sessions from public,anon,authenticated;

create function public.bf_animal_quiz_offline_prepare(p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare run_value uuid;session_value uuid;expires_value timestamptz:=clock_timestamp()+interval '30 days';
 question_values uuid[];questions_value jsonb;week_value date:=public.bf_ranked_week_start(clock_timestamp());
begin
 if p_user is null or not exists(select 1 from public.profiles where id=p_user) then
  raise exception 'Sign in to prepare the Animal Art Quiz';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('animal-quiz:'||p_user,0));
 if exists(select 1 from public.bf_animal_quiz_runs where user_id=p_user
   and status in('playing','paused','revealing')) then
  raise exception 'Finish or resume your current quiz run before preparing offline play';
 end if;
 insert into public.bf_minigame_weeks(game,week_start) values('animalquiz',week_value)
  on conflict do nothing;
 insert into public.bf_animal_quiz_runs(user_id,week_start,status)
  values(p_user,week_value,'playing') returning id into run_value;
 for i in 1..20 loop
  perform public.bf_animal_quiz_make_question(run_value,false);
 end loop;
 update public.bf_animal_quiz_questions set deadline_at=expires_value
  where run_id=run_value;
 select array_agg(q.id order by q.ordinal),
  jsonb_agg(jsonb_build_object(
   'id',q.id,'options',q.options,'art_path',q.art_path,'art_seed',q.art_seed,
   'element',q.element,'species',q.species,'correct_id',q.correct_choice,
   'correct_name',q.correct_name,'deadline_at',expires_value
  ) order by q.ordinal)
 into question_values,questions_value
 from public.bf_animal_quiz_questions q where q.run_id=run_value;
 insert into public.bf_animal_quiz_offline_sessions(run_id,user_id,question_ids,expires_at)
  values(run_value,p_user,question_values,expires_value) returning session_id into session_value;
 return jsonb_build_object(
  'offline_session_id',session_value,'run_id',run_value,'expires_at',expires_value,
  'questions',questions_value,'state',public.bf_animal_quiz_state(p_user)
 );
end $$;

create function public.bf_animal_quiz_offline_complete(
 p_user uuid,p_session uuid,p_request uuid,p_answers jsonb
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.bf_animal_quiz_offline_sessions;r public.bf_animal_quiz_runs;
 a record;q public.bf_animal_quiz_questions;choice_value uuid;correct_value boolean;
 score_value integer:=0;wrong_value integer:=0;count_value integer:=0;ordinal_value integer;
 reward_value integer;bonus_value integer;old_level integer;new_level integer;
 old_total integer;new_total integer;receipt_value jsonb;now_value timestamptz:=clock_timestamp();
 result_value jsonb;
begin
  if p_user is null or p_session is null or p_request is null or p_answers is null
  or jsonb_typeof(p_answers)<>'array' then raise exception 'Invalid offline quiz completion';end if;
 perform pg_advisory_xact_lock(hashtextextended('animal-quiz:'||p_user,0));
 select * into s from public.bf_animal_quiz_offline_sessions
  where session_id=p_session and user_id=p_user for update;
 if s.session_id is null then raise exception 'Offline quiz session not found';end if;
 if s.completed_at is not null then
  if s.completion_request<>p_request then raise exception 'This offline quiz was already submitted';end if;
  return s.completion_result;
 end if;
 if s.expires_at<=now_value then raise exception 'The offline quiz session expired; no rewards were applied';end if;
 select * into r from public.bf_animal_quiz_runs where id=s.run_id and user_id=p_user for update;
 if r.id is null or r.status not in('playing','paused','revealing') then
  raise exception 'The prepared quiz run is no longer active';
 end if;
 if r.week_start<>public.bf_ranked_week_start(now_value) then
  raise exception 'This quiz week has ended; the offline result cannot be submitted';
 end if;
 if jsonb_array_length(p_answers)>cardinality(s.question_ids) then
  raise exception 'The offline result exceeds the prepared question pack';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
 for a in
  select value,ordinality from jsonb_array_elements(p_answers) with ordinality
  order by ordinality
 loop
  ordinal_value:=a.ordinality::integer;
  count_value:=count_value+1;
   if jsonb_typeof(a.value)<>'object' or coalesce(a.value->>'question_id','')='' then
    raise exception 'An offline answer must identify its prepared question';
   end if;
  if ordinal_value>cardinality(s.question_ids)
   or (a.value->>'question_id')::uuid<>s.question_ids[ordinal_value] then
   raise exception 'Offline answers are not in prepared order';
  end if;
  if wrong_value>=3 then raise exception 'The offline run ended after three wrong answers';end if;
  select * into q from public.bf_animal_quiz_questions
   where id=s.question_ids[ordinal_value] and run_id=s.run_id for update;
  if q.id is null or q.answered_at is not null then raise exception 'A prepared question is unavailable';end if;
  choice_value:=case when a.value->>'choice_id' is null or a.value->>'choice_id'='null'
    then null else (a.value->>'choice_id')::uuid end;
  if choice_value is not null and not exists(
   select 1 from jsonb_array_elements(q.options) option where option->>'id'=choice_value::text
  ) then raise exception 'An offline choice was not one of the displayed options';end if;
  correct_value:=choice_value is not null and choice_value=q.correct_choice;
  if correct_value then
   bonus_value:=case when mod(score_value+1,10)=0 then 10 else 0 end;
   reward_value:=2+bonus_value;
   select level,total_xp into old_level,old_total from public.profiles where id=p_user for update;
   if old_level is null then raise exception 'Player account is unavailable';end if;
   new_total:=old_total+reward_value;
   new_level:=public.level_for_xp(new_total);
   update public.profiles set total_xp=new_total,level=new_level where id=p_user;
   perform public.bf_credit_coins(p_user,'animal-quiz:'||q.id::text,'minigame',reward_value,
    jsonb_build_object('game','animalquiz','question_id',q.id,'account_xp',reward_value,
     'correct_answer_number',score_value+1,'milestone_bonus',bonus_value,'offline',true));
   receipt_value:=jsonb_build_object('account_xp',reward_value,'coins',reward_value,
    'milestone_bonus_xp',bonus_value,'milestone_bonus_coins',bonus_value,
    'level_before',old_level,'level_after',new_level,'timeout',false,'offline',true);
   score_value:=score_value+1;
  else
   wrong_value:=wrong_value+1;
   receipt_value:=jsonb_build_object('account_xp',0,'coins',0,'level_before',null,
    'level_after',null,'timeout',choice_value is null,'offline',true);
  end if;
  update public.bf_animal_quiz_questions set selected_choice=choice_value,is_correct=correct_value,
   answered_at=now_value,receipt=receipt_value where id=q.id;
 end loop;
 update public.bf_animal_quiz_runs set status='ended',score=score_value,wrong_answers=wrong_value,
  end_reason=case when wrong_value>=3 then 'three_strikes' else 'offline_complete' end,
  ended_at=now_value,best_at=case when score_value>0 then now_value else null end,
  feedback_question_id=case when count_value=0 then null else s.question_ids[count_value] end,
  answered_since_resume=true where id=r.id;
  perform public.bf_animal_quiz_weekly_refresh();
 result_value:=public.bf_animal_quiz_state(p_user);
 update public.bf_animal_quiz_offline_sessions set completion_request=p_request,
  completion_result=result_value,completed_at=now_value where session_id=s.session_id;
 return result_value;
end $$;

revoke all on function public.bf_animal_quiz_offline_prepare(uuid),
 public.bf_animal_quiz_offline_complete(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.bf_animal_quiz_offline_prepare(uuid),
 public.bf_animal_quiz_offline_complete(uuid,uuid,uuid,jsonb) to service_role;

notify pgrst,'reload schema';
commit;
