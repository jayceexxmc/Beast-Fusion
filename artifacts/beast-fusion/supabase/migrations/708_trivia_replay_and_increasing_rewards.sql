begin;
set local lock_timeout='5s';

alter table public.bf_bible_trivia_runs
 add column if not exists question_count integer not null default 120
 check(question_count between 1 and 120);

update public.bf_bible_trivia_runs r
set question_count=case
 when s.session_id is not null then cardinality(s.question_ids)
 else greatest(1,120-greatest(
  0,
  (select count(*) from public.bf_bible_trivia_answers a
   where a.user_id=r.user_id and a.set_id=r.set_id)
  -(select count(*) from public.bf_bible_trivia_run_questions q
    where q.run_id=r.id and q.answered_at is not null)
 ))
end
from public.bf_bible_trivia_offline_sessions s
where r.status in('playing','paused','revealing')
 and s.run_id=r.id;

update public.bf_bible_trivia_runs r
set question_count=greatest(1,120-greatest(
 0,
 (select count(*) from public.bf_bible_trivia_answers a
  where a.user_id=r.user_id and a.set_id=r.set_id)
 -(select count(*) from public.bf_bible_trivia_run_questions q
   where q.run_id=r.id and q.answered_at is not null)
))
where r.status in('playing','paused','revealing')
 and r.offline_session_id is null;

create table public.bf_bible_trivia_set_cosmetic_rewards(
 user_id uuid not null references public.profiles(id) on delete cascade,
 set_id text not null references public.bf_bible_trivia_sets(id),
 cosmetic_item_id uuid not null references public.bf_cosmetic_items(id) on delete restrict,
 awarded_at timestamptz not null default clock_timestamp(),
 primary key(user_id,set_id),
 unique(cosmetic_item_id)
);
alter table public.bf_bible_trivia_set_cosmetic_rewards enable row level security;
revoke all on public.bf_bible_trivia_set_cosmetic_rewards from public,anon,authenticated;

create or replace function public.bf_bible_trivia_grant_set_cosmetic(p_user uuid,p_set_id text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.bf_cosmetic_catalog;item public.bf_cosmetic_items;
begin
 if p_user is null or p_set_id is null then raise exception 'A player and Bible Trivia set are required';end if;
 perform pg_advisory_xact_lock(hashtextextended('bible-trivia:'||p_user,0));
 if exists(select 1 from public.bf_bible_trivia_set_cosmetic_rewards
   where user_id=p_user and set_id=p_set_id) then return null;end if;
 select * into c from public.bf_cosmetic_catalog catalog
  where not exists(select 1 from public.bf_cosmetic_items owned
   where owned.user_id=p_user and owned.key=catalog.key and owned.kind=catalog.kind)
  order by gen_random_uuid() limit 1;
 if not found then
  select * into c from public.bf_cosmetic_catalog order by gen_random_uuid() limit 1;
 end if;
 if not found then return null;end if;
 insert into public.bf_cosmetic_items(user_id,key,kind,source_exploration)
 values(p_user,c.key,c.kind,gen_random_uuid()) returning * into item;
 insert into public.bf_bible_trivia_set_cosmetic_rewards(user_id,set_id,cosmetic_item_id)
 values(p_user,p_set_id,item.id);
 return jsonb_build_object('id',item.id,'key',c.key,'kind',c.kind,'name',c.name,'symbol',c.symbol);
end $$;
revoke all on function public.bf_bible_trivia_grant_set_cosmetic(uuid,text) from public,anon,authenticated;
grant execute on function public.bf_bible_trivia_grant_set_cosmetic(uuid,text) to service_role;

do $patch$
declare definition text;anchor text;replacement text;
begin
 definition:=pg_get_functiondef('public.bf_bible_trivia_start(uuid,text,jsonb)'::regprocedure);
 anchor:='answered integer;previous_run public.bf_bible_trivia_runs;';
 if position(anchor in definition)=0 then raise exception 'Unexpected Bible Trivia start declaration';end if;
 definition:=replace(definition,anchor,'answered integer;expected_count integer;previous_run public.bf_bible_trivia_runs;');
 anchor:=$old$if answered>=120 then raise exception 'You have completed this Bible Trivia set. Choose another set.';end if;$old$;
 replacement:=$new$expected_count:=case when answered>=120 then 120 else 120-answered end;$new$;
 if position(anchor in definition)=0 then raise exception 'Unexpected completed-set start guard';end if;
 definition:=replace(definition,anchor,replacement);
 anchor:='insert into public.bf_bible_trivia_runs(user_id,set_id,week_start,status,score,wrong_answers,correct_streak,best_at)';
 replacement:='insert into public.bf_bible_trivia_runs(user_id,set_id,week_start,status,question_count,score,wrong_answers,correct_streak,best_at)';
 if position(anchor in definition)=0 then raise exception 'Unexpected online run insert columns';end if;
 definition:=replace(definition,anchor,replacement);
 anchor:=$old$values(p_user,p_set_id,week_value,'playing',carry_score,carry_misses,carry_streak,carry_best_at)$old$;
 replacement:=$new$values(p_user,p_set_id,week_value,'playing',expected_count,carry_score,carry_misses,carry_streak,carry_best_at)$new$;
 if position(anchor in definition)=0 then raise exception 'Unexpected online run insert values';end if;
 execute replace(definition,anchor,replacement);
end $patch$;

do $patch$
declare definition text;anchor text;replacement text;
begin
 definition:=pg_get_functiondef('public.bf_bible_trivia_offline_prepare(uuid,text,jsonb)'::regprocedure);
 anchor:='answered integer;previous_run public.bf_bible_trivia_runs;';
 if position(anchor in definition)=0 then raise exception 'Unexpected offline-prepare declaration';end if;
 definition:=replace(definition,anchor,'answered integer;expected_count integer;previous_run public.bf_bible_trivia_runs;');
 anchor:=$old$if answered>=120 or jsonb_array_length(p_questions)<>120-answered then raise exception 'This set changed. Refresh the question list and try again';end if;$old$;
 replacement:=$new$expected_count:=case when answered>=120 then 120 else 120-answered end;
  if jsonb_array_length(p_questions)<>expected_count then raise exception 'This set changed. Refresh the question list and try again';end if;$new$;
 if position(anchor in definition)=0 then raise exception 'Unexpected offline set-size validation';end if;
 definition:=replace(definition,anchor,replacement);
 anchor:='insert into public.bf_bible_trivia_runs(user_id,set_id,week_start,status,offline_session_id,score,wrong_answers,correct_streak,best_at)';
 replacement:='insert into public.bf_bible_trivia_runs(user_id,set_id,week_start,status,offline_session_id,question_count,score,wrong_answers,correct_streak,best_at)';
 if position(anchor in definition)=0 then raise exception 'Unexpected offline run insert columns';end if;
 definition:=replace(definition,anchor,replacement);
 anchor:=$old$values(p_user,p_set_id,week_value,'playing',session_value,carry_score,carry_misses,carry_streak,carry_best_at)$old$;
 replacement:=$new$values(p_user,p_set_id,week_value,'playing',session_value,expected_count,carry_score,carry_misses,carry_streak,carry_best_at)$new$;
 if position(anchor in definition)=0 then raise exception 'Unexpected offline run insert values';end if;
 execute replace(definition,anchor,replacement);
end $patch$;

do $patch$
declare definition text;anchor text;replacement text;
begin
 definition:=pg_get_functiondef('public.bf_bible_trivia_advance(uuid,jsonb)'::regprocedure);
 anchor:=$old$select count(*) into answered from public.bf_bible_trivia_answers where user_id=p_user and set_id=r.set_id;
 if answered>=120 then$old$;
 replacement:=$new$if r.current_ordinal>=r.question_count then$new$;
 if position(anchor in definition)=0 then raise exception 'Unexpected Bible Trivia advance completion check';end if;
 execute replace(definition,anchor,replacement);
end $patch$;

do $patch$
declare definition text;anchor text;replacement text;
begin
 definition:=pg_get_functiondef('public.bf_bible_trivia_answer(uuid,uuid,uuid)'::regprocedure);
 anchor:='new_level integer;new_total integer;answered_count integer;receipt_value jsonb;';
 if position(anchor in definition)=0 then raise exception 'Unexpected Bible Trivia answer declaration';end if;
 definition:=replace(definition,anchor,anchor||'new_answer boolean:=false;completion_reward jsonb;');

 anchor:=$old$if correct_value then
  reward:=2;bonus:=case when mod(r.score+1,10)=0 then 10 else 0 end;reward:=reward+bonus;
  perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
  select level,total_xp+reward into old_level,new_total from public.profiles where id=p_user for update;
  if old_level is null then raise exception 'Player account is unavailable';end if;
  new_level:=public.level_for_xp(new_total);
  update public.profiles set total_xp=new_total,level=new_level where id=p_user;
  perform public.bf_credit_coins(p_user,'bible-trivia:'||q.id::text,'minigame',reward,
   jsonb_build_object('game','bibletrivia','question_id',q.question_id,'account_xp',reward,'milestone_bonus',bonus));
 end if;$old$;
 replacement:=$new$select not exists(select 1 from public.bf_bible_trivia_answers
   where user_id=p_user and set_id=r.set_id and question_id=q.question_id) into new_answer;
  if correct_value and new_answer then
   bonus:=case when mod(r.score+1,10)=0 then 10 else 0 end;
   reward:=2+(r.score+1)+bonus;
   perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
   select level,total_xp+reward into old_level,new_total from public.profiles where id=p_user for update;
   if old_level is null then raise exception 'Player account is unavailable';end if;
   new_level:=public.level_for_xp(new_total);
   update public.profiles set total_xp=new_total,level=new_level where id=p_user;
   perform public.bf_credit_coins(p_user,'bible-trivia:'||q.id::text,'minigame',reward,
    jsonb_build_object('game','bibletrivia','question_id',q.question_id,'account_xp',reward,'milestone_bonus',bonus));
  end if;$new$;
 if position(anchor in definition)=0 then raise exception 'Unexpected Bible Trivia answer reward block';end if;
 definition:=replace(definition,anchor,replacement);

 anchor:='values(p_user,r.set_id,q.question_id,r.id,correct_value,now_value);';
 replacement:='values(p_user,r.set_id,q.question_id,r.id,correct_value,now_value) on conflict(user_id,set_id,question_id) do nothing;';
 if position(anchor in definition)=0 then raise exception 'Unexpected Bible Trivia answer ledger insert';end if;
 definition:=replace(definition,anchor,replacement);

 anchor:=$old$status=case when misses_value>=3 or answered_count>=120 then 'ended' else 'revealing' end,$old$;
 replacement:=$new$status=case when misses_value>=3 or r.current_ordinal>=r.question_count then 'ended' else 'revealing' end,$new$;
 if position(anchor in definition)=0 then raise exception 'Unexpected Bible Trivia answer end condition';end if;
 definition:=replace(definition,anchor,replacement);
 anchor:=$old$end_reason=case when misses_value>=3 then 'three_strikes' when answered_count>=120 then 'set_complete' else null end,$old$;
 replacement:=$new$end_reason=case when misses_value>=3 then 'three_strikes' when r.current_ordinal>=r.question_count then 'set_complete' else null end,$new$;
 if position(anchor in definition)=0 then raise exception 'Unexpected Bible Trivia answer end reason';end if;
 definition:=replace(definition,anchor,replacement);
 anchor:=$old$ended_at=case when misses_value>=3 or answered_count>=120 then now_value else null end,$old$;
 replacement:=$new$ended_at=case when misses_value>=3 or r.current_ordinal>=r.question_count then now_value else null end,$new$;
 if position(anchor in definition)=0 then raise exception 'Unexpected Bible Trivia answer end timestamp';end if;
 definition:=replace(definition,anchor,replacement);

 anchor:=$old$if correct_value then
  insert into public.bf_minigame_weekly_entries(game,week_start,user_id,wins,won_coins,last_win_at)
  values('bibletrivia',r.week_start,p_user,r.score+1,0,now_value)$old$;
 replacement:=$new$if misses_value<3 and r.current_ordinal>=r.question_count then
   completion_reward:=public.bf_bible_trivia_grant_set_cosmetic(p_user,r.set_id);
   update public.bf_bible_trivia_run_questions
    set receipt=coalesce(receipt,'{}'::jsonb)||jsonb_build_object('completion_reward',completion_reward)
    where id=q.id and run_id=r.id;
  end if;
  if correct_value then
   insert into public.bf_minigame_weekly_entries(game,week_start,user_id,wins,won_coins,last_win_at)
  values('bibletrivia',r.week_start,p_user,r.score+1,0,now_value)$new$;
 if position(anchor in definition)=0 then raise exception 'Unexpected Bible Trivia completion reward location';end if;
 execute replace(definition,anchor,replacement);
end $patch$;

create or replace function public.bf_bible_trivia_offline_complete(
 p_user uuid,p_session uuid,p_request uuid,p_answers jsonb
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
 s public.bf_bible_trivia_offline_sessions;
 r public.bf_bible_trivia_runs;
 q public.bf_bible_trivia_run_questions;
 now_value timestamptz:=clock_timestamp();
 wrong_events jsonb;
 event jsonb;
 question_payload jsonb;
 answer_count integer;
 raw_wrong_count integer;
 score_value integer:=0;
 running_score integer:=0;
 streak_value integer:=0;
 misses_value integer:=0;
 bonus integer;
 answer_reward integer;
 reward integer:=0;
 old_level integer;
 new_total integer;
 new_level integer;
 turn integer;
 selected uuid;
 is_correct_value boolean;
 new_answer boolean;
 inserted_count integer;
 seen_turns integer[]:='{}';
 result jsonb;
 week_value date;
 completion_reward jsonb;
 feedback_question uuid;
begin
 if p_user is null or p_session is null or p_request is null or jsonb_typeof(p_answers) is distinct from 'object'
  or p_answers->>'version' is distinct from '1'
  or jsonb_typeof(p_answers->'answered_count') is distinct from 'number'
  or (p_answers->>'answered_count')!~'^[0-9]+$'
  or jsonb_typeof(p_answers->'wrong_answers') is distinct from 'array'
 then raise exception 'Invalid saved Bible Trivia result';end if;
 answer_count:=(p_answers->>'answered_count')::integer;
 wrong_events:=p_answers->'wrong_answers';
 raw_wrong_count:=jsonb_array_length(wrong_events);
 if raw_wrong_count>answer_count then raise exception 'Invalid saved Bible Trivia miss count';end if;
 perform pg_advisory_xact_lock(hashtextextended('bible-trivia:'||p_user,0));
 select * into s from public.bf_bible_trivia_offline_sessions
  where session_id=p_session and user_id=p_user for update;
 if s.session_id is null then raise exception 'Offline Bible Trivia session not found';end if;
 if s.completed_at is not null then
  if s.completion_request<>p_request then raise exception 'This offline Bible Trivia result was already submitted';end if;
  return s.completion_result;
 end if;
 if s.expires_at<=now_value then raise exception 'The prepared offline set expired without applying rewards';end if;
 select * into r from public.bf_bible_trivia_runs where id=s.run_id and user_id=p_user for update;
 if r.id is null or r.status not in('playing','paused','revealing') then raise exception 'The prepared Bible Trivia run is no longer active';end if;
 if r.week_start<>public.bf_ranked_week_start(now_value) then raise exception 'This Bible Trivia week has ended; the offline result cannot be submitted';end if;
 if answer_count>cardinality(s.question_ids) or answer_count>r.question_count then
  raise exception 'The saved result includes questions outside its prepared pack';end if;
 perform 1 from public.bf_bible_trivia_run_questions
  where run_id=r.id and ordinal<=answer_count order by ordinal for update;
 if(select count(*) from public.bf_bible_trivia_run_questions where run_id=r.id and ordinal<=answer_count)<>answer_count then
  raise exception 'A prepared Bible Trivia question is unavailable';end if;
 turn:=0;
 for event in select value from jsonb_array_elements(wrong_events) loop
  if jsonb_typeof(event) is distinct from 'object'
   or jsonb_typeof(event->'turn') is distinct from 'number'
   or (event->>'turn')!~'^[0-9]+$' then raise exception 'Invalid saved Bible Trivia mistake';end if;
  turn:=(event->>'turn')::integer;
  if turn<1 or turn>answer_count or turn=any(seen_turns)
   or (event->>'question_id') is distinct from s.question_ids[turn] then
   raise exception 'Saved Bible Trivia mistakes are not in prepared question order';end if;
  seen_turns:=array_append(seen_turns,turn);
  select payload into question_payload from public.bf_bible_trivia_run_questions
   where run_id=r.id and ordinal=turn;
  selected:=nullif(event->>'choice_id','null')::uuid;
  if selected=(question_payload->>'correct_id')::uuid
   or (selected is not null and not exists(
    select 1 from jsonb_array_elements(question_payload->'options') o where o->>'id'=selected::text
   )) then raise exception 'Invalid saved Bible Trivia choice';end if;
 end loop;
 running_score:=r.score;
 streak_value:=r.correct_streak;
 misses_value:=r.wrong_answers;
 for turn in 1..answer_count loop
  select * into q from public.bf_bible_trivia_run_questions
   where run_id=r.id and ordinal=turn for update;
  select value into event from jsonb_array_elements(wrong_events)
   where (value->>'turn')::integer=turn;
  is_correct_value:=not found;
  if is_correct_value then
   score_value:=score_value+1;
   running_score:=running_score+1;
   streak_value:=streak_value+1;
   if streak_value>=7 then
    streak_value:=0;
    if misses_value>0 then misses_value:=misses_value-1;end if;
   end if;
   selected:=q.correct_choice;
  else
   misses_value:=least(misses_value+1,3);
   streak_value:=0;
   selected:=nullif(event->>'choice_id','null')::uuid;
  end if;
  if misses_value>=3 and turn<answer_count then raise exception 'The offline run continued after three misses';end if;
  insert into public.bf_bible_trivia_answers(user_id,set_id,question_id,run_id,is_correct,answered_at)
  values(p_user,s.set_id,q.question_id,r.id,is_correct_value,now_value)
  on conflict(user_id,set_id,question_id) do nothing;
  get diagnostics inserted_count=row_count;
  new_answer:=inserted_count>0;
  bonus:=0;
  answer_reward:=0;
  if is_correct_value and new_answer then
   bonus:=case when mod(running_score,10)=0 then 10 else 0 end;
   answer_reward:=2+running_score+bonus;
   reward:=reward+answer_reward;
  end if;
  update public.bf_bible_trivia_run_questions set answered_at=now_value,selected_choice=selected,
   is_correct=is_correct_value,receipt=jsonb_build_object(
    'offline',true,'account_xp',answer_reward,'coins',answer_reward,
    'milestone_bonus_xp',bonus,'milestone_bonus_coins',bonus)
   where id=q.id;
  feedback_question:=q.id;
 end loop;
 perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
 select level,total_xp into old_level,new_total from public.profiles where id=p_user for update;
 if old_level is null then raise exception 'Player account is unavailable';end if;
 new_level:=old_level;
 if reward>0 then
  new_total:=new_total+reward;
  new_level:=public.level_for_xp(new_total);
  update public.profiles set total_xp=new_total,level=new_level where id=p_user;
  perform public.bf_credit_coins(p_user,'bible-trivia-offline:'||s.session_id::text,'minigame',reward,
   jsonb_build_object('game','bibletrivia','offline',true,'correct_answers',score_value,
    'account_xp',reward,'milestone_bonus',((r.score+score_value)/10-(r.score/10))*10));
 end if;
 week_value:=r.week_start;
 update public.bf_bible_trivia_runs set score=r.score+score_value,wrong_answers=misses_value,
  correct_streak=streak_value,current_question_id=null,feedback_question_id=feedback_question,
  status='ended',
  end_reason=case when misses_value>=3 then 'three_strikes'
   when answer_count>=r.question_count then 'set_complete' else 'offline_complete' end,
  ended_at=now_value,best_at=case when score_value>0 then now_value else best_at end
  where id=r.id;
 if misses_value<3 and answer_count>=r.question_count then
  completion_reward:=public.bf_bible_trivia_grant_set_cosmetic(p_user,s.set_id);
  if feedback_question is not null then
   update public.bf_bible_trivia_run_questions
    set receipt=coalesce(receipt,'{}'::jsonb)||jsonb_build_object('completion_reward',completion_reward)
    where id=feedback_question and run_id=r.id;
  end if;
 end if;
 if score_value>0 then
  insert into public.bf_minigame_weekly_entries(game,week_start,user_id,wins,won_coins,last_win_at)
  values('bibletrivia',week_value,p_user,r.score+score_value,0,now_value)
  on conflict(game,week_start,user_id) do update
   set wins=greatest(public.bf_minigame_weekly_entries.wins,excluded.wins),
    last_win_at=case when excluded.wins>public.bf_minigame_weekly_entries.wins
     then excluded.last_win_at else public.bf_minigame_weekly_entries.last_win_at end;
 end if;
 result:=public.bf_bible_trivia_state(p_user);
 update public.bf_bible_trivia_offline_sessions set completion_request=p_request,
  completion_result=result,completed_at=now_value where session_id=s.session_id;
 return result;
end $$;

do $patch$
declare definition text;anchor text;replacement text;
begin
 definition:=pg_get_functiondef('public.bf_animal_quiz_answer(uuid,uuid,uuid)'::regprocedure);
 anchor:=$old$milestone_bonus:=case when mod(r.score+1,10)=0 then 10 else 0 end;
  reward_amount:=2+milestone_bonus;$old$;
 replacement:=$new$milestone_bonus:=case when mod(r.score+1,10)=0 then 10 else 0 end;
  reward_amount:=2+(r.score+1)+milestone_bonus;$new$;
 if position(anchor in definition)=0 then raise exception 'Unexpected Animal Art Quiz online reward calculation';end if;
 execute replace(definition,anchor,replacement);

 definition:=pg_get_functiondef('public.bf_animal_quiz_offline_complete(uuid,uuid,uuid,jsonb)'::regprocedure);
 anchor:='reward:=score_value*2+(score_value/10)*10;';
 replacement:='reward:=score_value*2+(score_value*(score_value+1)/2)+(score_value/10)*10;';
 if position(anchor in definition)=0 then raise exception 'Unexpected Animal Art Quiz offline summary reward';end if;
 definition:=replace(definition,anchor,replacement);
 anchor:=$old$last_reward:=case when correct_value then 2+case when mod(last_turn-last_wrong_count,10)=0 then 10 else 0 end else 0 end;$old$;
 replacement:=$new$last_reward:=case when correct_value then 2+(last_turn-last_wrong_count)
    +case when mod(last_turn-last_wrong_count,10)=0 then 10 else 0 end else 0 end;$new$;
 if position(anchor in definition)=0 then raise exception 'Unexpected Animal Art Quiz offline reward receipt';end if;
 definition:=replace(definition,anchor,replacement);
 anchor:=$old$'milestone_bonus_xp',greatest(0,last_reward-2),'milestone_bonus_coins',greatest(0,last_reward-2),$old$;
 replacement:=$new$'milestone_bonus_xp',case when last_reward>0 and mod(last_turn-last_wrong_count,10)=0 then 10 else 0 end,
    'milestone_bonus_coins',case when last_reward>0 and mod(last_turn-last_wrong_count,10)=0 then 10 else 0 end,$new$;
 if position(anchor in definition)=0 then raise exception 'Unexpected Animal Art Quiz offline milestone receipt';end if;
 execute replace(definition,anchor,replacement);
end $patch$;

notify pgrst,'reload schema';
commit;
