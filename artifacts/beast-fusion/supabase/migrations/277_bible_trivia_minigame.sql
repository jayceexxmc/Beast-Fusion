begin;
set local lock_timeout = '5s';

alter table public.bf_minigame_weeks
 drop constraint bf_minigame_weeks_game_check;
alter table public.bf_minigame_weeks
 add constraint bf_minigame_weeks_game_check
 check (game in ('blackjack','chess','checkers','beastdoku','animalquiz','connect_four','bibletrivia'));

create table public.bf_bible_trivia_sets (
 id text primary key check(id in('genesis','exodus','kingdom','wisdom','gospels','church')),
 title text not null,
 description text not null,
 total_questions integer not null default 120 check(total_questions=120)
);
insert into public.bf_bible_trivia_sets(id,title,description) values
 ('genesis','Genesis & the Patriarchs','Creation, the early families, and the stories of Abraham, Isaac, Jacob, and Joseph.'),
 ('exodus','Exodus & the Wilderness','Moses, the deliverance from Egypt, the covenant, and Israel’s wilderness journey.'),
 ('kingdom','Israel’s Leaders & Kings','Joshua, the judges, Ruth, Samuel, and the beginnings of Israel’s monarchy.'),
 ('wisdom','Prophets & Wisdom','Wisdom literature and the prophetic stories of Isaiah, Daniel, and Jonah.'),
 ('gospels','Jesus & the Gospels','Jesus’ teaching, miracles, parables, death, and resurrection.'),
 ('church','Acts, Letters & Revelation','The early church, apostolic teaching, faith, and the final vision of Revelation.');

create table public.bf_bible_trivia_runs (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.profiles(id) on delete cascade,
 set_id text not null references public.bf_bible_trivia_sets(id),
 week_start date not null check(extract(isodow from week_start)=1),
 status text not null check(status in('playing','paused','revealing','ended')),
 score integer not null default 0 check(score>=0),
 wrong_answers integer not null default 0 check(wrong_answers between 0 and 3),
 correct_streak integer not null default 0 check(correct_streak between 0 and 6),
 current_ordinal integer not null default 1 check(current_ordinal>0),
 current_question_id uuid,
 feedback_question_id uuid,
 paused_question_ms integer not null default 12000 check(paused_question_ms between 0 and 12000),
 offline_session_id uuid,
 end_reason text check(end_reason in('three_strikes','set_complete','browser_left','week_closed','offline_complete')),
 started_at timestamptz not null default clock_timestamp(),
 ended_at timestamptz,
 best_at timestamptz,
 check((status='ended')=(ended_at is not null)),
 check((status='ended')=(end_reason is not null))
);
create unique index bf_bible_trivia_one_open_run
 on public.bf_bible_trivia_runs(user_id)
 where status in('playing','paused','revealing');
create index bf_bible_trivia_runs_week
 on public.bf_bible_trivia_runs(week_start,user_id,score desc,best_at);

create table public.bf_bible_trivia_run_questions (
 id uuid primary key default gen_random_uuid(),
 run_id uuid not null references public.bf_bible_trivia_runs(id) on delete cascade,
 ordinal integer not null check(ordinal>0),
 question_id text not null,
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 correct_choice uuid not null,
 selected_choice uuid,
 is_correct boolean,
 answered_at timestamptz,
 deadline_at timestamptz,
 receipt jsonb,
 created_at timestamptz not null default clock_timestamp(),
 unique(run_id,ordinal),
 unique(run_id,question_id),
 check((answered_at is null)=(is_correct is null))
);
create index bf_bible_trivia_run_questions_order
 on public.bf_bible_trivia_run_questions(run_id,ordinal);

create table public.bf_bible_trivia_answers (
 user_id uuid not null references public.profiles(id) on delete cascade,
 set_id text not null references public.bf_bible_trivia_sets(id),
 question_id text not null,
 run_id uuid not null references public.bf_bible_trivia_runs(id) on delete cascade,
 is_correct boolean not null,
 answered_at timestamptz not null default clock_timestamp(),
 primary key(user_id,set_id,question_id)
);
create index bf_bible_trivia_answers_user_set
 on public.bf_bible_trivia_answers(user_id,set_id,answered_at);

create table public.bf_bible_trivia_offline_sessions (
 session_id uuid primary key default gen_random_uuid(),
 run_id uuid not null unique references public.bf_bible_trivia_runs(id) on delete cascade,
 user_id uuid not null references public.profiles(id) on delete cascade,
 set_id text not null references public.bf_bible_trivia_sets(id),
 question_ids text[] not null check(cardinality(question_ids) between 1 and 120),
 expires_at timestamptz not null,
 completion_request uuid,
 completion_result jsonb,
 completed_at timestamptz
);

alter table public.bf_bible_trivia_sets enable row level security;
alter table public.bf_bible_trivia_runs enable row level security;
alter table public.bf_bible_trivia_run_questions enable row level security;
alter table public.bf_bible_trivia_answers enable row level security;
alter table public.bf_bible_trivia_offline_sessions enable row level security;
revoke all on public.bf_bible_trivia_sets,public.bf_bible_trivia_runs,
 public.bf_bible_trivia_run_questions,public.bf_bible_trivia_answers,
 public.bf_bible_trivia_offline_sessions from public,anon,authenticated;

create function public.bf_bible_trivia_store_question(
 p_run uuid,p_ordinal integer,p_payload jsonb,p_deadline_seconds integer default 12
) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare qid text;correct_value uuid;new_id uuid;option_count integer;
begin
 qid:=p_payload->>'question_id';
 if qid is null or qid!~'^(genesis|exodus|kingdom|wisdom|gospels|church)-[0-9]{3}$'
  or jsonb_typeof(p_payload->'options') is distinct from 'array'
  or jsonb_array_length(p_payload->'options')<>4
  or nullif(trim(p_payload->>'prompt'),'') is null
  or nullif(trim(p_payload->>'correct_answer'),'') is null
  or nullif(trim(p_payload->>'reference'),'') is null
  or nullif(trim(p_payload->>'explanation'),'') is null
 then raise exception 'The Bible Trivia question is invalid';end if;
 correct_value:=nullif(p_payload->>'correct_id','')::uuid;
 if correct_value is null or not exists(
  select 1 from jsonb_array_elements(p_payload->'options') o
  where o->>'id'=correct_value::text and nullif(trim(o->>'text'),'') is not null
 ) then raise exception 'The Bible Trivia answer choices are invalid';end if;
 select count(*) into option_count from(
  select lower(trim(o->>'text')) label from jsonb_array_elements(p_payload->'options') o
  group by lower(trim(o->>'text'))
 ) unique_options;
 if option_count<>4 then raise exception 'The Bible Trivia answer choices must be distinct';end if;
 new_id:=gen_random_uuid();
 insert into public.bf_bible_trivia_run_questions(id,run_id,ordinal,question_id,payload,correct_choice,deadline_at)
 values(new_id,p_run,p_ordinal,qid,p_payload,correct_value,
  case when p_deadline_seconds is null then null else clock_timestamp()+make_interval(secs=>p_deadline_seconds) end);
 return new_id;
end $$;

create function public.bf_bible_trivia_state(p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_bible_trivia_runs;q public.bf_bible_trivia_run_questions;
 now_value timestamptz:=clock_timestamp();current_week date:=public.bf_ranked_week_start(clock_timestamp());
 sets_value jsonb;question_value jsonb;feedback_value jsonb;best_value integer;
begin
 if p_user is null or not exists(select 1 from public.profiles where id=p_user) then
  raise exception 'Sign in to play Bible Trivia';end if;
 select * into r from public.bf_bible_trivia_runs where user_id=p_user
  order by started_at desc,id desc limit 1 for update;
 if r.id is not null and r.status<>'ended' and r.week_start<>current_week then
  update public.bf_bible_trivia_runs set status='ended',end_reason='week_closed',
   ended_at=now_value,current_question_id=null,feedback_question_id=null where id=r.id;
  select * into r from public.bf_bible_trivia_runs where id=r.id;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',s.id,'title',s.title,'description',s.description,'total',s.total_questions,
   'answered',coalesce(p.answered,0),'completed',coalesce(p.answered,0)>=s.total_questions,
   'answered_question_ids',coalesce(p.question_ids,'[]'::jsonb)
  ) order by s.id),'[]'::jsonb)
 into sets_value
 from public.bf_bible_trivia_sets s
 left join(
  select a.set_id,count(*)::integer answered,jsonb_agg(a.question_id order by a.question_id) question_ids
  from public.bf_bible_trivia_answers a where a.user_id=p_user group by a.set_id
 )p on p.set_id=s.id;
 select coalesce(max(score),0) into best_value from public.bf_bible_trivia_runs where user_id=p_user;
 if r.id is null then
  return jsonb_build_object('run',null,'status','ready','score',0,'wrong_answers',0,
   'correct_streak',0,'best_score',best_value,'end_reason',null,'selected_set',null,
   'question',null,'feedback',null,'sets',sets_value,'server_time',now_value);
 end if;
 if r.current_question_id is not null then
  select * into q from public.bf_bible_trivia_run_questions where id=r.current_question_id and run_id=r.id;
 elsif r.feedback_question_id is not null then
  select * into q from public.bf_bible_trivia_run_questions where id=r.feedback_question_id and run_id=r.id;
 end if;
 if q.id is not null then
  question_value:=jsonb_build_object('id',q.id,'question_id',q.question_id,
   'prompt',q.payload->>'prompt','options',q.payload->'options','deadline_at',q.deadline_at);
  if q.answered_at is not null then
   feedback_value:=jsonb_build_object('selected_id',q.selected_choice,'correct_id',q.correct_choice,
    'is_correct',q.is_correct,'correct_answer',q.payload->>'correct_answer',
    'reference',q.payload->>'reference','explanation',q.payload->>'explanation',
    'heart_restored',coalesce((q.receipt->>'heart_restored')::boolean,false),
    'receipt',coalesce(q.receipt,'{}'::jsonb));
  end if;
 end if;
 return jsonb_build_object(
  'run',jsonb_build_object('id',r.id,'set_id',r.set_id,'week_start',r.week_start,
   'started_at',r.started_at,'status',r.status,'score',r.score,'wrong_answers',r.wrong_answers,
   'correct_streak',r.correct_streak,'end_reason',r.end_reason,'offline_session_id',r.offline_session_id),
  'status',r.status,'score',r.score,'wrong_answers',r.wrong_answers,'correct_streak',r.correct_streak,
  'best_score',best_value,'end_reason',r.end_reason,'selected_set',r.set_id,
  'question',question_value,'feedback',feedback_value,'sets',sets_value,'server_time',now_value);
end $$;

create function public.bf_bible_trivia_start(p_user uuid,p_set_id text,p_question jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_bible_trivia_runs;run_value uuid;week_value date:=public.bf_ranked_week_start(clock_timestamp());
 answered integer;
begin
 if p_user is null or not exists(select 1 from public.profiles where id=p_user) then raise exception 'Sign in to play Bible Trivia';end if;
 if not exists(select 1 from public.bf_bible_trivia_sets where id=p_set_id) then raise exception 'Choose one of the six Bible Trivia sets';end if;
 perform pg_advisory_xact_lock(hashtextextended('bible-trivia:'||p_user,0));
 select * into r from public.bf_bible_trivia_runs where user_id=p_user and status in('playing','paused','revealing') limit 1 for update;
 if r.id is not null then return public.bf_bible_trivia_state(p_user);end if;
 select count(*) into answered from public.bf_bible_trivia_answers where user_id=p_user and set_id=p_set_id;
 if answered>=120 then raise exception 'You have completed this Bible Trivia set. Choose another set.';end if;
 if p_question->>'question_id' not like p_set_id||'-%' then raise exception 'The first question does not belong to this set';end if;
 insert into public.bf_minigame_weeks(game,week_start) values('bibletrivia',week_value) on conflict do nothing;
 insert into public.bf_bible_trivia_runs(user_id,set_id,week_start,status)
 values(p_user,p_set_id,week_value,'playing') returning id into run_value;
 update public.bf_bible_trivia_runs set current_question_id=
  public.bf_bible_trivia_store_question(run_value,1,p_question,12) where id=run_value;
 return public.bf_bible_trivia_state(p_user);
end $$;

create function public.bf_bible_trivia_offline_prepare(p_user uuid,p_set_id text,p_questions jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare run_value uuid;session_value uuid:=gen_random_uuid();week_value date:=public.bf_ranked_week_start(clock_timestamp());
 answered integer;item jsonb;ordinal_value integer:=0;ids text[]:='{}';first_question uuid;expires_value timestamptz:=clock_timestamp()+interval '48 hours';
begin
 if p_user is null or not exists(select 1 from public.profiles where id=p_user) then raise exception 'Sign in to play Bible Trivia';end if;
 if not exists(select 1 from public.bf_bible_trivia_sets where id=p_set_id) then raise exception 'Choose one of the six Bible Trivia sets';end if;
 if jsonb_typeof(p_questions) is distinct from 'array' or jsonb_array_length(p_questions)<1
  or jsonb_array_length(p_questions)>120 then raise exception 'The offline Bible Trivia pack is invalid';end if;
 perform pg_advisory_xact_lock(hashtextextended('bible-trivia:'||p_user,0));
 if exists(select 1 from public.bf_bible_trivia_runs where user_id=p_user and status in('playing','paused','revealing')) then
  raise exception 'Finish or sync your current Bible Trivia run before starting another';end if;
 select count(*) into answered from public.bf_bible_trivia_answers where user_id=p_user and set_id=p_set_id;
 if answered>=120 or jsonb_array_length(p_questions)<>120-answered then raise exception 'This set changed. Refresh the question list and try again';end if;
 for item in select value from jsonb_array_elements(p_questions) loop
  if item->>'question_id' not like p_set_id||'-%' then raise exception 'An offline question does not belong to this set';end if;
  if item->>'question_id'=any(ids) then raise exception 'The offline question pack contains a duplicate';end if;
  ordinal_value:=ordinal_value+1;ids:=array_append(ids,item->>'question_id');
 end loop;
 insert into public.bf_minigame_weeks(game,week_start) values('bibletrivia',week_value) on conflict do nothing;
 insert into public.bf_bible_trivia_runs(user_id,set_id,week_start,status,offline_session_id)
 values(p_user,p_set_id,week_value,'playing',session_value) returning id into run_value;
 ordinal_value:=0;
 for item in select value from jsonb_array_elements(p_questions) loop
  ordinal_value:=ordinal_value+1;
  if ordinal_value=1 then
   first_question:=public.bf_bible_trivia_store_question(run_value,ordinal_value,item,null);
  else
   perform public.bf_bible_trivia_store_question(run_value,ordinal_value,item,null);
  end if;
 end loop;
 update public.bf_bible_trivia_runs set current_question_id=first_question,current_ordinal=1 where id=run_value;
 insert into public.bf_bible_trivia_offline_sessions(session_id,run_id,user_id,set_id,question_ids,expires_at)
 values(session_value,run_value,p_user,p_set_id,ids,expires_value);
 return jsonb_build_object('offline_session_id',session_value,'run_id',run_value,
  'expires_at',expires_value,'state',public.bf_bible_trivia_state(p_user));
end $$;

create function public.bf_bible_trivia_advance(p_user uuid,p_question jsonb default null) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_bible_trivia_runs;next_ordinal integer;next_question uuid;answered integer;
begin
 perform pg_advisory_xact_lock(hashtextextended('bible-trivia:'||p_user,0));
 select * into r from public.bf_bible_trivia_runs where user_id=p_user
  and status in('playing','paused','revealing') order by started_at desc limit 1 for update;
 if r.id is null then raise exception 'No Bible Trivia run is active';end if;
 if r.status<>'revealing' then raise exception 'Wait for the current answer before continuing';end if;
 select count(*) into answered from public.bf_bible_trivia_answers where user_id=p_user and set_id=r.set_id;
 if answered>=120 then
  update public.bf_bible_trivia_runs set status='ended',end_reason='set_complete',ended_at=clock_timestamp(),
   current_question_id=null where id=r.id;
  return public.bf_bible_trivia_state(p_user);
 end if;
 next_ordinal:=r.current_ordinal+1;
 if r.offline_session_id is not null then
  select id into next_question from public.bf_bible_trivia_run_questions where run_id=r.id and ordinal=next_ordinal;
  if next_question is null then raise exception 'The saved offline question pack is incomplete';end if;
 else
  if p_question is null or p_question->>'question_id' not like r.set_id||'-%' then raise exception 'The next question does not belong to this set';end if;
  next_question:=public.bf_bible_trivia_store_question(r.id,next_ordinal,p_question,12);
 end if;
 update public.bf_bible_trivia_runs set current_question_id=next_question,current_ordinal=next_ordinal,
  status='playing',feedback_question_id=null where id=r.id;
 return public.bf_bible_trivia_state(p_user);
end $$;

create function public.bf_bible_trivia_answer(p_user uuid,p_question uuid,p_choice uuid default null) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_bible_trivia_runs;q public.bf_bible_trivia_run_questions;
 now_value timestamptz:=clock_timestamp();choice_value uuid;correct_value boolean;streak_value integer;
 misses_value integer;heart_value boolean:=false;reward integer:=0;bonus integer:=0;old_level integer;
 new_level integer;new_total integer;answered_count integer;receipt_value jsonb;
begin
 if p_user is null then raise exception 'Sign in to play Bible Trivia';end if;
 perform pg_advisory_xact_lock(hashtextextended('bible-trivia:'||p_user,0));
 select * into r from public.bf_bible_trivia_runs where user_id=p_user
  and status in('playing','paused','revealing','ended') order by started_at desc limit 1 for update;
 if r.id is null then raise exception 'No Bible Trivia run is active';end if;
 if r.status='ended' then return public.bf_bible_trivia_state(p_user);end if;
 if r.week_start<>public.bf_ranked_week_start(now_value) then
  update public.bf_bible_trivia_runs set status='ended',end_reason='week_closed',
   ended_at=now_value,current_question_id=null where id=r.id;
  return public.bf_bible_trivia_state(p_user);
 end if;
 if r.status<>'playing' or r.current_question_id<>p_question then raise exception 'That is not the current Bible Trivia question';end if;
 select * into q from public.bf_bible_trivia_run_questions where id=p_question and run_id=r.id for update;
 if q.id is null or q.answered_at is not null then raise exception 'That Bible Trivia question has already been answered';end if;
 if q.deadline_at is not null and q.deadline_at>now_value and p_choice is null then raise exception 'The 12-second timer has not expired yet';end if;
 if q.deadline_at is not null and q.deadline_at>now_value and p_choice is not null and not exists(
  select 1 from jsonb_array_elements(q.payload->'options') o where o->>'id'=p_choice::text
 ) then raise exception 'Choose one of the four displayed answers';end if;
 choice_value:=case when q.deadline_at is not null and q.deadline_at<=now_value then null else p_choice end;
 correct_value:=choice_value is not null and choice_value=q.correct_choice;
 streak_value:=case when correct_value then r.correct_streak+1 else 0 end;
 misses_value:=case when correct_value then r.wrong_answers else least(r.wrong_answers+1,3) end;
 if streak_value>=7 then
  streak_value:=0;
  if misses_value>0 then misses_value:=misses_value-1;heart_value:=true;end if;
 end if;
 if correct_value then
  reward:=2;bonus:=case when mod(r.score+1,10)=0 then 10 else 0 end;reward:=reward+bonus;
  perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
  select level,total_xp+reward into old_level,new_total from public.profiles where id=p_user for update;
  if old_level is null then raise exception 'Player account is unavailable';end if;
  new_level:=public.level_for_xp(new_total);
  update public.profiles set total_xp=new_total,level=new_level where id=p_user;
  perform public.bf_credit_coins(p_user,'bible-trivia:'||q.id::text,'minigame',reward,
   jsonb_build_object('game','bibletrivia','question_id',q.question_id,'account_xp',reward,'milestone_bonus',bonus));
 end if;
 receipt_value:=jsonb_build_object('account_xp',reward,'coins',reward,'milestone_bonus_xp',bonus,
  'milestone_bonus_coins',bonus,'level_before',old_level,'level_after',new_level,'timeout',choice_value is null,
  'heart_restored',heart_value);
 update public.bf_bible_trivia_run_questions set answered_at=now_value,selected_choice=choice_value,
  is_correct=correct_value,receipt=receipt_value where id=q.id;
 insert into public.bf_bible_trivia_answers(user_id,set_id,question_id,run_id,is_correct,answered_at)
 values(p_user,r.set_id,q.question_id,r.id,correct_value,now_value);
 select count(*) into answered_count from public.bf_bible_trivia_answers where user_id=p_user and set_id=r.set_id;
 update public.bf_bible_trivia_runs set score=score+case when correct_value then 1 else 0 end,
  wrong_answers=misses_value,correct_streak=streak_value,feedback_question_id=q.id,current_question_id=null,
  status=case when misses_value>=3 or answered_count>=120 then 'ended' else 'revealing' end,
  end_reason=case when misses_value>=3 then 'three_strikes' when answered_count>=120 then 'set_complete' else null end,
  ended_at=case when misses_value>=3 or answered_count>=120 then now_value else null end,
  best_at=case when correct_value then now_value else best_at end where id=r.id;
 if correct_value then
  insert into public.bf_minigame_weekly_entries(game,week_start,user_id,wins,won_coins,last_win_at)
  values('bibletrivia',r.week_start,p_user,r.score+1,0,now_value)
  on conflict(game,week_start,user_id) do update set wins=greatest(public.bf_minigame_weekly_entries.wins,excluded.wins),
   last_win_at=case when excluded.wins>public.bf_minigame_weekly_entries.wins then excluded.last_win_at else public.bf_minigame_weekly_entries.last_win_at end;
 end if;
 return public.bf_bible_trivia_state(p_user);
end $$;

create function public.bf_bible_trivia_pause(p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_bible_trivia_runs;q public.bf_bible_trivia_run_questions;remaining integer;
begin
 select * into r from public.bf_bible_trivia_runs where user_id=p_user and status='playing' limit 1 for update;
 if r.id is null then return public.bf_bible_trivia_state(p_user);end if;
 select * into q from public.bf_bible_trivia_run_questions where id=r.current_question_id and run_id=r.id for update;
 remaining:=case when q.deadline_at is null then 12000 else greatest(0,least(12000,floor(extract(epoch from(q.deadline_at-clock_timestamp()))*1000)::integer)) end;
 update public.bf_bible_trivia_runs set status='paused',paused_question_ms=remaining where id=r.id;
 return public.bf_bible_trivia_state(p_user);
end $$;

create function public.bf_bible_trivia_resume(p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_bible_trivia_runs;
begin
 select * into r from public.bf_bible_trivia_runs where user_id=p_user and status='paused' limit 1 for update;
 if r.id is null then return public.bf_bible_trivia_state(p_user);end if;
 if r.offline_session_id is null then
  update public.bf_bible_trivia_run_questions set deadline_at=clock_timestamp()+make_interval(secs=>r.paused_question_ms/1000.0)
   where id=r.current_question_id and run_id=r.id;
 end if;
 update public.bf_bible_trivia_runs set status='playing' where id=r.id;
 return public.bf_bible_trivia_state(p_user);
end $$;

create function public.bf_bible_trivia_leave(p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_bible_trivia_runs;
begin
 select * into r from public.bf_bible_trivia_runs where user_id=p_user
  and status in('playing','revealing') order by started_at desc limit 1 for update;
 if r.id is not null then
  update public.bf_bible_trivia_runs set status='ended',end_reason='browser_left',ended_at=clock_timestamp(),
   current_question_id=null where id=r.id;
 end if;
 return public.bf_bible_trivia_state(p_user);
end $$;

create function public.bf_bible_trivia_offline_complete(
 p_user uuid,p_session uuid,p_request uuid,p_answers jsonb
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.bf_bible_trivia_offline_sessions;r public.bf_bible_trivia_runs;
 now_value timestamptz:=clock_timestamp();wrong_events jsonb;event jsonb;question_payload jsonb;
  answer_count integer;raw_wrong_count integer;score_value integer:=0;
 streak_value integer:=0;misses_value integer:=0;bonus integer;reward integer;old_level integer;
  new_total integer;new_level integer;turn integer;selected uuid;is_correct_value boolean;seen_turns integer[]:='{}';
 q public.bf_bible_trivia_run_questions;result jsonb;week_value date;
begin
 if p_user is null or p_session is null or p_request is null or jsonb_typeof(p_answers) is distinct from 'object'
  or p_answers->>'version' is distinct from '1'
  or jsonb_typeof(p_answers->'answered_count') is distinct from 'number'
  or (p_answers->>'answered_count')!~'^[0-9]+$'
  or jsonb_typeof(p_answers->'wrong_answers') is distinct from 'array'
 then raise exception 'Invalid saved Bible Trivia result';end if;
 answer_count:=(p_answers->>'answered_count')::integer;wrong_events:=p_answers->'wrong_answers';
 raw_wrong_count:=jsonb_array_length(wrong_events);
  if raw_wrong_count>answer_count then raise exception 'Invalid saved Bible Trivia miss count';end if;
 perform pg_advisory_xact_lock(hashtextextended('bible-trivia:'||p_user,0));
 select * into s from public.bf_bible_trivia_offline_sessions where session_id=p_session and user_id=p_user for update;
 if s.session_id is null then raise exception 'Offline Bible Trivia session not found';end if;
 if s.completed_at is not null then
  if s.completion_request<>p_request then raise exception 'This offline Bible Trivia result was already submitted';end if;
  return s.completion_result;
 end if;
 if s.expires_at<=now_value then raise exception 'The prepared offline set expired without applying rewards';end if;
 select * into r from public.bf_bible_trivia_runs where id=s.run_id and user_id=p_user for update;
 if r.id is null or r.status not in('playing','paused','revealing') then raise exception 'The prepared Bible Trivia run is no longer active';end if;
 if r.week_start<>public.bf_ranked_week_start(now_value) then raise exception 'This Bible Trivia week has ended; the offline result cannot be submitted';end if;
 if answer_count>cardinality(s.question_ids) then raise exception 'The saved result includes questions outside its prepared pack';end if;
 if exists(select 1 from public.bf_bible_trivia_answers where user_id=p_user and set_id=s.set_id
  and question_id=any(s.question_ids[1:answer_count])) then raise exception 'A prepared question was already rewarded';end if;
 perform 1 from public.bf_bible_trivia_run_questions where run_id=r.id and ordinal<=answer_count order by ordinal for update;
 if(select count(*) from public.bf_bible_trivia_run_questions where run_id=r.id and ordinal<=answer_count)<>answer_count then
  raise exception 'A prepared Bible Trivia question is unavailable';end if;
 turn:=0;
 for event in select value from jsonb_array_elements(wrong_events) loop
  if jsonb_typeof(event) is distinct from 'object' or jsonb_typeof(event->'turn') is distinct from 'number'
   or (event->>'turn')!~'^[0-9]+$' then raise exception 'Invalid saved Bible Trivia mistake';end if;
  turn:=(event->>'turn')::integer;
  if turn<1 or turn>answer_count or (event->>'question_id') is distinct from s.question_ids[turn]
   or not exists(select 1 from public.bf_bible_trivia_run_questions qq where qq.run_id=r.id and qq.ordinal=turn)
  then raise exception 'Saved Bible Trivia mistakes are not in prepared question order';end if;
   if turn=any(seen_turns) then raise exception 'A saved Bible Trivia question has more than one answer';end if;
   seen_turns:=array_append(seen_turns,turn);
  select payload into question_payload from public.bf_bible_trivia_run_questions where run_id=r.id and ordinal=turn;
  selected:=nullif(event->>'choice_id','null')::uuid;
  if selected=(question_payload->>'correct_id')::uuid or
   (selected is not null and not exists(select 1 from jsonb_array_elements(question_payload->'options') o where o->>'id'=selected::text))
  then raise exception 'Invalid saved Bible Trivia choice';end if;
 end loop;
 for turn in 1..answer_count loop
  select * into q from public.bf_bible_trivia_run_questions where run_id=r.id and ordinal=turn for update;
  select value into event from jsonb_array_elements(wrong_events) where (value->>'turn')::integer=turn;
  is_correct_value:=not found;
  if is_correct_value then
   score_value:=score_value+1;streak_value:=streak_value+1;
   if streak_value>=7 then misses_value:=greatest(misses_value-1,0);streak_value:=0;end if;
   selected:=q.correct_choice;
  else
   misses_value:=least(misses_value+1,3);streak_value:=0;selected:=nullif(event->>'choice_id','null')::uuid;
  end if;
  if misses_value>=3 and turn<answer_count then raise exception 'The offline run continued after three misses';end if;
  update public.bf_bible_trivia_run_questions set answered_at=now_value,selected_choice=selected,is_correct=is_correct_value,
   receipt=jsonb_build_object('offline',true) where id=q.id;
  insert into public.bf_bible_trivia_answers(user_id,set_id,question_id,run_id,is_correct,answered_at)
   values(p_user,s.set_id,q.question_id,r.id,is_correct_value,now_value);
 end loop;
 reward:=score_value*2+(score_value/10)*10;
 perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
 select level,total_xp into old_level,new_total from public.profiles where id=p_user for update;
 if old_level is null then raise exception 'Player account is unavailable';end if;
 new_level:=old_level;
 if reward>0 then
  new_total:=new_total+reward;new_level:=public.level_for_xp(new_total);
  update public.profiles set total_xp=new_total,level=new_level where id=p_user;
  perform public.bf_credit_coins(p_user,'bible-trivia-offline:'||s.session_id::text,'minigame',reward,
   jsonb_build_object('game','bibletrivia','offline',true,'correct_answers',score_value,'account_xp',reward,'milestone_bonus',(score_value/10)*10));
 end if;
 select count(*) into answer_count from public.bf_bible_trivia_answers where user_id=p_user and set_id=s.set_id;
 week_value:=r.week_start;
 update public.bf_bible_trivia_runs set score=score_value,wrong_answers=misses_value,correct_streak=streak_value,
  current_question_id=null,feedback_question_id=(select id from public.bf_bible_trivia_run_questions where run_id=r.id and ordinal=turn),
  status='ended',end_reason=case when misses_value>=3 then 'three_strikes' when answer_count>=120 then 'set_complete' else 'offline_complete' end,
  ended_at=now_value,best_at=case when score_value>0 then now_value else null end where id=r.id;
 if score_value>0 then
  insert into public.bf_minigame_weekly_entries(game,week_start,user_id,wins,won_coins,last_win_at)
  values('bibletrivia',week_value,p_user,score_value,0,now_value)
  on conflict(game,week_start,user_id) do update set wins=greatest(public.bf_minigame_weekly_entries.wins,excluded.wins),
   last_win_at=case when excluded.wins>public.bf_minigame_weekly_entries.wins then excluded.last_win_at else public.bf_minigame_weekly_entries.last_win_at end;
 end if;
 result:=public.bf_bible_trivia_state(p_user);
 update public.bf_bible_trivia_offline_sessions set completion_request=p_request,completion_result=result,completed_at=now_value
  where session_id=s.session_id;
 return result;
end $$;

-- Make the new category available through the existing weekly leaderboard and
-- prize pipeline without changing its ranks, cadence, or reward amounts.
do $patch$
declare body text;needle text;replacement text;
begin
 body:=pg_get_functiondef('public.bf_minigame_weekly_state(text,date)'::regprocedure);
 needle:='p_game not in(''blackjack'',''chess'',''checkers'',''beastdoku'',''animalquiz'',''connect_four'')';
 if position(needle in body)=0 then raise exception 'Unexpected weekly leaderboard validation';end if;
 execute replace(body,needle,'p_game not in(''blackjack'',''chess'',''checkers'',''beastdoku'',''animalquiz'',''connect_four'',''bibletrivia'')');

 body:=pg_get_functiondef('public.bf_minigame_weekly_settle()'::regprocedure);
 needle:='else ''Checkers'' end;';
 if position(needle in body)=0 then raise exception 'Unexpected weekly minigame display names';end if;
 body:=replace(body,needle,'when ''bibletrivia'' then ''Bible Trivia'' else ''Checkers'' end;');
 needle:='else e.wins||'' wins'' end||';
 if position(needle in body)=0 then raise exception 'Unexpected weekly minigame score message';end if;
 replacement:='when w.game=''bibletrivia'' then e.wins||'' best correct-answer streak'' else e.wins||'' wins'' end||';
 execute replace(body,needle,replacement);
end $patch$;

revoke all on function public.bf_bible_trivia_store_question(uuid,integer,jsonb,integer),
 public.bf_bible_trivia_state(uuid),public.bf_bible_trivia_start(uuid,text,jsonb),
 public.bf_bible_trivia_offline_prepare(uuid,text,jsonb),public.bf_bible_trivia_advance(uuid,jsonb),
 public.bf_bible_trivia_answer(uuid,uuid,uuid),public.bf_bible_trivia_pause(uuid),
 public.bf_bible_trivia_resume(uuid),public.bf_bible_trivia_leave(uuid),
 public.bf_bible_trivia_offline_complete(uuid,uuid,uuid,jsonb)
 from public,anon,authenticated;
grant execute on function public.bf_bible_trivia_state(uuid),public.bf_bible_trivia_start(uuid,text,jsonb),
 public.bf_bible_trivia_offline_prepare(uuid,text,jsonb),public.bf_bible_trivia_advance(uuid,jsonb),
 public.bf_bible_trivia_answer(uuid,uuid,uuid),public.bf_bible_trivia_pause(uuid),
 public.bf_bible_trivia_resume(uuid),public.bf_bible_trivia_leave(uuid),
 public.bf_bible_trivia_offline_complete(uuid,uuid,uuid,jsonb)
 to service_role;

notify pgrst,'reload schema';
commit;
