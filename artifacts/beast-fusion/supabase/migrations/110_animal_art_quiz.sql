begin;

-- Reuse the established weekly minigame settlement and prize pipeline.
alter table public.bf_minigame_weeks
 drop constraint bf_minigame_weeks_game_check;
alter table public.bf_minigame_weeks
 add constraint bf_minigame_weeks_game_check
 check(game in('blackjack','chess','checkers','beastdoku','animalquiz'));

create table public.bf_animal_quiz_runs(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.profiles(id) on delete cascade,
 week_start date not null check(extract(isodow from week_start)=1),
 status text not null check(status in('playing','paused','revealing','ended')),
 score integer not null default 0 check(score>=0),
 wrong_answers integer not null default 0 check(wrong_answers between 0 and 3),
 pause_sequence integer not null default 0 check(pause_sequence between 0 and 3),
 pause_total integer not null default 0 check(pause_total>=0),
 resumed_at timestamptz,
 answered_since_resume boolean not null default false,
 feedback_question_id uuid,
 manipulation_flag boolean not null default false,
 end_reason text check(end_reason in('three_strikes','pause_flag','browser_left','week_closed')),
 started_at timestamptz not null default clock_timestamp(),
 best_at timestamptz,
 ended_at timestamptz,
 check((status='ended')=(ended_at is not null)),
 check((status='ended')=(end_reason is not null))
);
create unique index bf_animal_quiz_one_open_run
 on public.bf_animal_quiz_runs(user_id) where status in('playing','paused','revealing');
create index bf_animal_quiz_runs_week
 on public.bf_animal_quiz_runs(week_start,user_id,score desc,best_at);

create table public.bf_animal_quiz_questions(
 id uuid primary key default gen_random_uuid(),
 run_id uuid not null references public.bf_animal_quiz_runs(id) on delete cascade,
 ordinal integer not null check(ordinal>0),
 catalog_card_id uuid not null,
 species text not null,
 art_path text,
 art_seed integer not null,
 element text not null check(element in('Air','Water','Earth')),
 options jsonb not null check(jsonb_typeof(options)='array' and jsonb_array_length(options)=4),
 correct_choice uuid not null,
 correct_name text not null,
 selected_choice uuid,
 is_correct boolean,
 skipped_at timestamptz,
 answered_at timestamptz,
 deadline_at timestamptz,
 receipt jsonb,
 created_at timestamptz not null default clock_timestamp(),
 unique(run_id,ordinal),
 check((answered_at is null)=(is_correct is null)),
 check(answered_at is null or skipped_at is null)
);
create index bf_animal_quiz_questions_run on public.bf_animal_quiz_questions(run_id,ordinal desc);
alter table public.bf_animal_quiz_runs enable row level security;
alter table public.bf_animal_quiz_questions enable row level security;
revoke all on public.bf_animal_quiz_runs,public.bf_animal_quiz_questions
 from public,anon,authenticated;

-- Only the service-role API, after validating the Supabase bearer token, may
-- invoke the run mutations. Correct answers never appear in the state payload
-- before the matching question has been answered or skipped.
create function public.bf_animal_quiz_make_question(p_run uuid,p_paused boolean default false)
returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare a record;option_id uuid;answer_id uuid;opts jsonb:='[]'::jsonb;ordinal_value integer;
 question_id uuid;count_value integer:=0;species_value text;image_value text;
 seed_value integer;element_value text;name_value text;catalog_value uuid;
begin
 select coalesce(max(ordinal),0)+1 into ordinal_value
 from public.bf_animal_quiz_questions where run_id=p_run;

 for a in
  with source as(
   select c.id,coalesce(nullif(trim(s.name),''),c.name) label,c.species,
    nullif(trim(s.image_path),'') image_path,c.art_seed,c.element
   from public.bf_active_animal_catalog c
   left join public.bf_shared_defaults s on s.identity='animal:'||c.id::text
   where (not coalesce((select art_only from public.bf_catalog_presentation where singleton),false)
    or nullif(trim(s.image_path),'') is not null)
  ),unique_names as(
   select distinct on(lower(trim(source.label))) source.*
   from source
   where nullif(trim(source.label),'') is not null
   order by lower(trim(source.label)),random()
  ),recent as(
   select catalog_card_id from public.bf_animal_quiz_questions
   where run_id=p_run order by ordinal desc limit 20
  )
  select * from unique_names u
  where not exists(select 1 from recent where recent.catalog_card_id=u.id)
  order by random() limit 4
 loop
  option_id:=gen_random_uuid();
  opts:=opts||jsonb_build_array(jsonb_build_object('id',option_id,'name',a.label));
  count_value:=count_value+1;
  if count_value=1 then
   answer_id:=option_id;
   catalog_value:=a.id;
   species_value:=coalesce(nullif(trim(a.species),''),a.label);
   image_value:=a.image_path;
   seed_value:=coalesce(a.art_seed,1);
   element_value:=a.element;
   name_value:=a.label;
  end if;
 end loop;
 if count_value<>4 then raise exception 'Not enough active animal cards to build a four-choice question';end if;
 question_id:=gen_random_uuid();
 insert into public.bf_animal_quiz_questions(
  id,run_id,ordinal,catalog_card_id,species,art_path,art_seed,element,options,
  correct_choice,correct_name,deadline_at)
 values(question_id,p_run,ordinal_value,catalog_value,species_value,image_value,
  seed_value,element_value,opts,answer_id,name_value,
  case when p_paused then null else clock_timestamp()+interval '7 seconds' end);
 return question_id;
end $$;

create function public.bf_animal_quiz_state(p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_animal_quiz_runs;q public.bf_animal_quiz_questions;
 now_value timestamptz:=clock_timestamp();current_week date:=public.bf_ranked_week_start(clock_timestamp());
 question_value jsonb;feedback_value jsonb;best_value integer;
begin
 if p_user is null or not exists(select 1 from public.profiles where id=p_user) then
  raise exception 'Sign in to play the Animal Art Quiz';
 end if;
 select * into r from public.bf_animal_quiz_runs
  where user_id=p_user order by started_at desc,id desc limit 1 for update;
 if r.id is null then
  select coalesce(max(score),0) into best_value from public.bf_animal_quiz_runs where user_id=p_user;
  return jsonb_build_object('run',null,'status','ready','score',0,'wrong_answers',0,
   'best_score',best_value,'end_reason',null,'question',null,'feedback',null,'server_time',now_value);
 end if;
 if r.status<>'ended' and r.week_start<>current_week then
  update public.bf_animal_quiz_runs set status='ended',end_reason='week_closed',
   ended_at=now_value,feedback_question_id=null where id=r.id;
  select * into r from public.bf_animal_quiz_runs where id=r.id;
 elsif r.status='playing' then
  select * into q from public.bf_animal_quiz_questions
   where run_id=r.id and answered_at is null and skipped_at is null
   order by ordinal desc limit 1 for update;
  if q.id is not null and q.deadline_at<=now_value then
   update public.bf_animal_quiz_questions set answered_at=now_value,is_correct=false,
    selected_choice=null,receipt=jsonb_build_object('account_xp',0,'coins',0,'timeout',true)
   where id=q.id;
   update public.bf_animal_quiz_runs set wrong_answers=wrong_answers+1,
    status=case when wrong_answers+1>=3 then 'ended' else 'revealing' end,
    end_reason=case when wrong_answers+1>=3 then 'three_strikes' else null end,
    ended_at=case when wrong_answers+1>=3 then now_value else null end,
    feedback_question_id=q.id,answered_since_resume=true,pause_sequence=0
   where id=r.id;
   select * into r from public.bf_animal_quiz_runs where id=r.id;
  end if;
 end if;

 if r.status='playing' then
  select * into q from public.bf_animal_quiz_questions
   where run_id=r.id and answered_at is null and skipped_at is null
   order by ordinal desc limit 1;
 elsif r.status in('revealing','ended') and r.feedback_question_id is not null then
  select * into q from public.bf_animal_quiz_questions
   where id=r.feedback_question_id and run_id=r.id and answered_at is not null and skipped_at is null;
 end if;
 if q.id is not null then
  question_value:=jsonb_build_object('id',q.id,'options',q.options,'art_path',q.art_path,
   'art_seed',q.art_seed,'element',q.element,'species',q.species,'deadline_at',q.deadline_at);
  if q.answered_at is not null then
   feedback_value:=jsonb_build_object('selected_id',q.selected_choice,'correct_id',q.correct_choice,
    'is_correct',q.is_correct,'correct_name',q.correct_name,'timed_out',q.selected_choice is null,
    'receipt',coalesce(q.receipt,'{}'::jsonb));
  end if;
 end if;
 select coalesce(max(score),0) into best_value from public.bf_animal_quiz_runs where user_id=p_user;
 return jsonb_build_object('run',jsonb_build_object('id',r.id,'week_start',r.week_start,
   'started_at',r.started_at,'status',r.status,'score',r.score,'wrong_answers',r.wrong_answers,
   'pause_total',r.pause_total,'end_reason',r.end_reason,'manipulation_flag',r.manipulation_flag),
  'status',r.status,'score',r.score,'wrong_answers',r.wrong_answers,'best_score',best_value,
  'end_reason',r.end_reason,'question',question_value,'feedback',feedback_value,'server_time',now_value);
end $$;

create function public.bf_animal_quiz_start(p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_animal_quiz_runs;run_id uuid;week_value date:=public.bf_ranked_week_start(clock_timestamp());
begin
 if p_user is null or not exists(select 1 from public.profiles where id=p_user) then
  raise exception 'Sign in to play the Animal Art Quiz';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('animal-quiz:'||p_user,0));
 select * into r from public.bf_animal_quiz_runs where user_id=p_user
  and status in('playing','paused','revealing') order by started_at desc limit 1 for update;
 if r.id is not null then return public.bf_animal_quiz_state(p_user);end if;
 insert into public.bf_minigame_weeks(game,week_start) values('animalquiz',week_value)
  on conflict do nothing;
 insert into public.bf_animal_quiz_runs(user_id,week_start,status)
  values(p_user,week_value,'playing') returning id into run_id;
 perform public.bf_animal_quiz_make_question(run_id,false);
 return public.bf_animal_quiz_state(p_user);
end $$;

create function public.bf_animal_quiz_answer(p_user uuid,p_question uuid,p_choice uuid default null)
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

create function public.bf_animal_quiz_advance(p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_animal_quiz_runs;q public.bf_animal_quiz_questions;
 now_value timestamptz:=clock_timestamp();
begin
 if p_user is null then raise exception 'Sign in to play the Animal Art Quiz';end if;
 perform pg_advisory_xact_lock(hashtextextended('animal-quiz:'||p_user,0));
 select * into r from public.bf_animal_quiz_runs where user_id=p_user
  and status in('revealing','paused','ended') order by started_at desc limit 1 for update;
 if r.id is null then raise exception 'No Animal Art Quiz run is active';end if;
 if r.status='ended' then return public.bf_animal_quiz_state(p_user);end if;
 if r.week_start<>public.bf_ranked_week_start(now_value) then
  update public.bf_animal_quiz_runs set status='ended',end_reason='week_closed',
   ended_at=now_value,feedback_question_id=null where id=r.id;
  return public.bf_animal_quiz_state(p_user);
 end if;
 if r.status='paused' then return public.bf_animal_quiz_state(p_user);end if;
 if r.status<>'revealing' then raise exception 'Your next question is already active';end if;
 select * into q from public.bf_animal_quiz_questions where id=r.feedback_question_id and run_id=r.id;
 if q.id is null or q.answered_at>now_value-interval '1 second' then
  raise exception 'Review the answer before the next question';
 end if;
 update public.bf_animal_quiz_runs set status='playing',feedback_question_id=null where id=r.id;
 perform public.bf_animal_quiz_make_question(r.id,false);
 return public.bf_animal_quiz_state(p_user);
end $$;

create function public.bf_animal_quiz_pause(p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_animal_quiz_runs;q public.bf_animal_quiz_questions;
 now_value timestamptz:=clock_timestamp();next_pause integer;flag_value boolean;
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
 next_pause:=r.pause_sequence+1;
 flag_value:=next_pause>=3 or (r.answered_since_resume and r.resumed_at is not null
  and now_value<=r.resumed_at+interval '60 seconds');
 if r.status='playing' then
  update public.bf_animal_quiz_questions set skipped_at=now_value,deadline_at=null
   where run_id=r.id and answered_at is null and skipped_at is null;
 end if;
 if flag_value then
  update public.bf_animal_quiz_runs set status='ended',pause_sequence=least(next_pause,3),
   pause_total=pause_total+1,manipulation_flag=true,end_reason='pause_flag',
   ended_at=now_value,feedback_question_id=null where id=r.id;
 else
  update public.bf_animal_quiz_runs set status='paused',pause_sequence=next_pause,
   pause_total=pause_total+1,feedback_question_id=null where id=r.id;
  perform public.bf_animal_quiz_make_question(r.id,true);
 end if;
 return public.bf_animal_quiz_state(p_user);
end $$;

create function public.bf_animal_quiz_resume(p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_animal_quiz_runs;q public.bf_animal_quiz_questions;
 now_value timestamptz:=clock_timestamp();
begin
 if p_user is null then raise exception 'Sign in to resume the Animal Art Quiz';end if;
 perform pg_advisory_xact_lock(hashtextextended('animal-quiz:'||p_user,0));
 select * into r from public.bf_animal_quiz_runs where user_id=p_user and status='paused'
  order by started_at desc limit 1 for update;
 if r.id is null then raise exception 'There is no paused Animal Art Quiz to resume';end if;
 if r.week_start<>public.bf_ranked_week_start(now_value) then
  update public.bf_animal_quiz_runs set status='ended',end_reason='week_closed',ended_at=now_value
   where id=r.id;
  return public.bf_animal_quiz_state(p_user);
 end if;
 select * into q from public.bf_animal_quiz_questions where run_id=r.id
  and answered_at is null and skipped_at is null order by ordinal desc limit 1 for update;
 if q.id is null then perform public.bf_animal_quiz_make_question(r.id,true);
  select * into q from public.bf_animal_quiz_questions where run_id=r.id
   and answered_at is null and skipped_at is null order by ordinal desc limit 1 for update;
 end if;
 update public.bf_animal_quiz_questions set deadline_at=now_value+interval '7 seconds' where id=q.id;
 update public.bf_animal_quiz_runs set status='playing',resumed_at=now_value,
  answered_since_resume=false where id=r.id;
 return public.bf_animal_quiz_state(p_user);
end $$;

create function public.bf_animal_quiz_leave(p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_animal_quiz_runs;q public.bf_animal_quiz_questions;now_value timestamptz:=clock_timestamp();
begin
 if p_user is null then raise exception 'Sign in to end the Animal Art Quiz';end if;
 perform pg_advisory_xact_lock(hashtextextended('animal-quiz:'||p_user,0));
 select * into r from public.bf_animal_quiz_runs where user_id=p_user
  and status in('playing','revealing','paused','ended') order by started_at desc limit 1 for update;
 if r.id is null or r.status in('paused','ended') then return public.bf_animal_quiz_state(p_user);end if;
 if r.week_start<>public.bf_ranked_week_start(now_value) then
  update public.bf_animal_quiz_runs set status='ended',end_reason='week_closed',ended_at=now_value,
   feedback_question_id=null where id=r.id;
 else
  select * into q from public.bf_animal_quiz_questions where run_id=r.id
   and answered_at is null and skipped_at is null order by ordinal desc limit 1 for update;
  if q.id is not null then
   update public.bf_animal_quiz_questions set answered_at=now_value,is_correct=false,
    selected_choice=null,deadline_at=null,
    receipt=jsonb_build_object('account_xp',0,'coins',0,'left_browser',true)
   where id=q.id;
  end if;
  update public.bf_animal_quiz_runs set status='ended',wrong_answers=least(wrong_answers+1,3),
   end_reason='browser_left',ended_at=now_value,
   feedback_question_id=case when q.id is null then null else q.id end where id=r.id;
 end if;
 return public.bf_animal_quiz_state(p_user);
end $$;

-- Store the best single-run streak in the established weekly standings' wins
-- slot. Public state exposes it as "score" and "best streak"; result updates
-- remain batched by the already-configured hourly refresh.
create function public.bf_animal_quiz_weekly_refresh() returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare first_week date;current_week date:=public.bf_ranked_week_start(clock_timestamp());
 period record;changed integer:=0;affected integer;
begin
 select c.first_week into first_week from public.bf_minigame_weekly_config c where singleton;
 if first_week is null or current_week<first_week then return 0;end if;
 insert into public.bf_minigame_weeks(game,week_start) values('animalquiz',current_week)
  on conflict do nothing;
 for period in select week_start from public.bf_minigame_weeks
  where game='animalquiz' and settled_at is null and week_start>=first_week and week_start<=current_week
  order by week_start
 loop
  with best as(
   select user_id,max(score)::integer score from public.bf_animal_quiz_runs
   where week_start=period.week_start and score>0 group by user_id
  ),best_times as(
   select r.user_id,b.score,min(r.best_at) best_at
   from best b join public.bf_animal_quiz_runs r on r.user_id=b.user_id
    and r.week_start=period.week_start and r.score=b.score
   group by r.user_id,b.score
  )
  insert into public.bf_minigame_weekly_entries(game,week_start,user_id,wins,won_coins,last_win_at)
   select 'animalquiz',period.week_start,user_id,score,0,best_at from best_times
  on conflict(game,week_start,user_id) do update set wins=excluded.wins,
   won_coins=0,last_win_at=excluded.last_win_at
  where public.bf_minigame_weekly_entries.wins is distinct from excluded.wins
   or public.bf_minigame_weekly_entries.last_win_at is distinct from excluded.last_win_at;
  get diagnostics affected=row_count;changed:=changed+affected;
 end loop;
 return changed;
end $$;

-- Add the quiz to the existing hourly snapshot without changing its cadence.
do $patch$
declare body text;needle text;
begin
 body:=pg_get_functiondef('public.bf_weekly_leaderboards_refresh(boolean)'::regprocedure);
 needle:=' update public.bf_weekly_leaderboard_refresh_state set refreshed_at=clock_timestamp() where singleton;';
 if strpos(body,needle)=0 then raise exception 'Unexpected weekly refresh function';end if;
 body:=replace(body,needle,E' perform public.bf_animal_quiz_weekly_refresh();\n'||needle);
 execute body;

 body:=pg_get_functiondef('public.bf_minigame_weekly_settle()'::regprocedure);
 needle:='title:=case w.game when ''beastdoku'' then ''Beastdoku'' when ''blackjack'' then ''Blackjack'' when ''chess'' then ''Chess'' else ''Checkers'' end;';
 if strpos(body,needle)=0 then raise exception 'Unexpected minigame settlement title';end if;
 body:=replace(body,needle,
  'title:=case w.game when ''beastdoku'' then ''Beastdoku'' when ''blackjack'' then ''Blackjack'' when ''chess'' then ''Chess'' when ''animalquiz'' then ''Animal Art Quiz'' else ''Checkers'' end;');
 needle:='case when w.game=''blackjack'' then e.won_coins||'' coins won''';
 if strpos(body,needle)=0 then raise exception 'Unexpected minigame settlement copy';end if;
 body:=replace(body,needle,
  'case when w.game=''animalquiz'' then e.wins||'' correct answers in your best streak'' when w.game=''blackjack'' then e.won_coins||'' coins won''');
 needle:='jsonb_build_array(jsonb_build_object(''kind'',''coins'',''quantity'',(payout->>''coins'')::integer,''name'',''Coins''),';
 if strpos(body,needle)=0 then raise exception 'Unexpected weekly prize gift array';end if;
 body:=replace(body,needle,
  'jsonb_build_array(jsonb_build_object(''kind'',''coins'',''quantity'',(payout->>''coins'')::integer,''name'',''Coins''),');
 needle:='jsonb_build_object(''kind'',''minigame_weekly_mythic'',''key'',w.game,''quantity'',(payout->>''mythics'')::integer,''name'',''Random Mythic animal'')),';
 if strpos(body,needle)=0 then raise exception 'Unexpected weekly Mythic gift';end if;
 body:=replace(body,needle,
  'jsonb_build_object(''kind'',''minigame_weekly_mythic'',''key'',w.game,''quantity'',(payout->>''mythics'')::integer,''name'',''Random Mythic animal''))||case when w.game=''animalquiz'' and e.final_position<=10 then jsonb_build_array(jsonb_build_object(''kind'',''blessed_crate'',''quantity'',1,''name'',''Blessed Crate'')) else ''[]''::jsonb end,');
 execute body;

 body:=pg_get_functiondef('public.bf_minigame_weekly_state(text,date)'::regprocedure);
 needle:='p_game not in(''blackjack'',''chess'',''checkers'',''beastdoku'')';
 if strpos(body,needle)=0 then raise exception 'Unexpected weekly minigame allowlist';end if;
 body:=replace(body,needle,'p_game not in(''blackjack'',''chess'',''checkers'',''beastdoku'',''animalquiz'')');
 needle:='''reward'',public.bf_youknow_weekly_reward(r.position)) item,r.position';
 if strpos(body,needle)=0 then raise exception 'Unexpected weekly leaderboard reward field';end if;
 body:=replace(body,needle,
  '''reward'',public.bf_youknow_weekly_reward(r.position)||case when p_game=''animalquiz'' and r.position<=10 then jsonb_build_object(''blessed_crates'',1) else ''{}''::jsonb end) item,r.position');
 needle:='''reward'',public.bf_youknow_weekly_reward(r.position),';
 if strpos(body,needle)=0 then raise exception 'Unexpected own weekly reward field';end if;
 body:=replace(body,needle,
  '''reward'',public.bf_youknow_weekly_reward(r.position)||case when p_game=''animalquiz'' and r.position<=10 then jsonb_build_object(''blessed_crates'',1) else ''{}''::jsonb end,');
 execute body;
end $patch$;

-- The Blessed Crate is the existing Bible Hub sealed-crate balance. Inbox
-- delivery adds a sealed crate; it does not open or substitute its contents.
do $patch$
declare body text;needle text;
begin
 body:=pg_get_functiondef('public.bf_inbox_claim(uuid)'::regprocedure);
 needle:='elsif g->>''kind''=''crate'' then';
 if strpos(body,needle)=0 then raise exception 'Unexpected inbox crate claim branch';end if;
 body:=replace(body,needle,
  'elsif g->>''kind''=''blessed_crate'' then
    if qty<1 or qty>10 then raise exception ''Invalid Blessed Crate quantity'';end if;
    insert into public.bf_bible_progress(user_id,sealed_crates) values(uid,qty)
     on conflict(user_id) do update set sealed_crates=public.bf_bible_progress.sealed_crates+excluded.sealed_crates;
   elsif g->>''kind''=''crate'' then');
 execute body;
end $patch$;

revoke all on function public.bf_animal_quiz_make_question(uuid,boolean),
 public.bf_animal_quiz_state(uuid),public.bf_animal_quiz_start(uuid),
 public.bf_animal_quiz_answer(uuid,uuid,uuid),public.bf_animal_quiz_advance(uuid),
 public.bf_animal_quiz_pause(uuid),public.bf_animal_quiz_resume(uuid),
 public.bf_animal_quiz_leave(uuid),public.bf_animal_quiz_weekly_refresh()
 from public,anon,authenticated;
grant execute on function public.bf_animal_quiz_state(uuid),public.bf_animal_quiz_start(uuid),
 public.bf_animal_quiz_answer(uuid,uuid,uuid),public.bf_animal_quiz_advance(uuid),
 public.bf_animal_quiz_pause(uuid),public.bf_animal_quiz_resume(uuid),
 public.bf_animal_quiz_leave(uuid),public.bf_animal_quiz_weekly_refresh() to service_role;

insert into public.bf_minigame_weeks(game,week_start)
 values('animalquiz',public.bf_ranked_week_start(clock_timestamp())) on conflict do nothing;
select public.bf_animal_quiz_weekly_refresh();
notify pgrst,'reload schema';
commit;
