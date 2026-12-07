begin;
alter table public.bf_bible_progress
 add column daily_date date not null default (clock_timestamp() at time zone 'UTC')::date,
 add column daily_seconds numeric(10,3) not null default 0 check(daily_seconds between 0 and 60),
 add column streak_day integer not null default 0 check(streak_day between 0 and 7),
 add column streak_last_claim date;
create table public.bf_bible_streak_claims (
 user_id uuid not null references public.profiles(id) on delete cascade,
 claim_date date not null, request_id uuid not null, receipt jsonb not null,
 primary key(user_id,claim_date), unique(user_id,request_id)
);
alter table public.bf_bible_streak_claims enable row level security;
revoke all on public.bf_bible_streak_claims from public,anon,authenticated;
create function public.bf_bible_streak_state(p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.bf_bible_progress;today date:=(clock_timestamp() at time zone 'UTC')::date;day integer;sec integer;claimed boolean;
begin
 select * into s from public.bf_bible_progress where user_id=p_user;
 claimed:=coalesce(s.streak_last_claim=today,false);
 day:=case when claimed then s.streak_day when s.streak_last_claim=today-1 and s.streak_day<7 then s.streak_day+1 else 1 end;
 sec:=case when s.daily_date=today then floor(s.daily_seconds)::integer else 0 end;
 return jsonb_build_object('date',today,'timezone','UTC','seconds',sec,'required_seconds',60,
  'day',day,'completed_days',case when claimed then day else day-1 end,'coins',day*100,
  'variant_tokens',case when day=7 then 1 else 0 end,'claimed_today',claimed,
  'eligible',not claimed and sec>=60,'last_claim_date',s.streak_last_claim);
end $$;
create function public.bf_bible_streak_claim(p_user uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.bf_bible_progress;r jsonb;today date:=(clock_timestamp() at time zone 'UTC')::date;day integer;tokens integer;
begin
 if p_user is null or p_request is null then raise exception 'Sign in to claim';end if;
 perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
 select * into s from public.bf_bible_progress where user_id=p_user for update;
 select receipt into r from public.bf_bible_streak_claims where user_id=p_user and request_id=p_request;
 if r is not null then return r;end if;
 if s.streak_last_claim=today then raise exception 'Today''s Bible streak reward is already claimed';end if;
 if s.user_id is null or s.daily_date<>today or s.daily_seconds<60 then raise exception 'Read for one eligible minute today before claiming';end if;
 day:=case when s.streak_last_claim=today-1 and s.streak_day<7 then s.streak_day+1 else 1 end;
 tokens:=case when day=7 then 1 else 0 end;
 perform public.bf_credit_coins(p_user,'bible-streak:'||today,'bible',day*100,jsonb_build_object('streak_day',day,'claim_date',today));
 if tokens>0 then
  insert into public.bf_ranked_inventory(user_id,variant_tokens) values(p_user,tokens)
  on conflict(user_id) do update set variant_tokens=bf_ranked_inventory.variant_tokens+excluded.variant_tokens;
 end if;
 update public.bf_bible_progress set streak_day=day,streak_last_claim=today where user_id=p_user;
 r:=jsonb_build_object('day',day,'claim_date',today,'coins',day*100,'variant_tokens',tokens,'request_id',p_request);
 insert into public.bf_bible_streak_claims values(p_user,today,p_request,r);
 return r;
end $$;
do $$
declare body text;old text;
begin
 body:=pg_get_functiondef('public.bf_bible_state(uuid,uuid)'::regprocedure);
 old:='''server_time'',clock_timestamp())';
 if strpos(body,old)=0 then raise exception 'Unexpected Bible state definition';end if;
 execute replace(body,old,'''server_time'',clock_timestamp(),''daily_streak'',public.bf_bible_streak_state(p_user))');
 body:=pg_get_functiondef('public.bf_bible_heartbeat(uuid,uuid,boolean,boolean,boolean)'::regprocedure);
 old:='eligible boolean;';
 if strpos(body,old)=0 then raise exception 'Unexpected Bible heartbeat variables';end if;
 body:=replace(body,old,'eligible boolean;today date:=(n at time zone ''UTC'')::date;daily_elapsed numeric;');
 old:='elapsed:=extract(epoch from(n-s.last_heartbeat_at));';
 if strpos(body,old)=0 then raise exception 'Unexpected Bible heartbeat clock';end if;
 body:=replace(body,old,old||'
 if s.daily_date<>today then s.daily_seconds:=0;s.daily_date:=today;end if;
 daily_elapsed:=least(elapsed,extract(epoch from(n-(today::timestamp at time zone ''UTC''))));');
 old:='s.seconds:=least(600,s.seconds+elapsed);';
 if strpos(body,old)=0 then raise exception 'Unexpected Bible heartbeat accumulation';end if;
 body:=replace(body,old,old||'
  s.daily_seconds:=least(60,s.daily_seconds+daily_elapsed);');
 old:='set seconds=s.seconds,active_session=p_session,';
 if strpos(body,old)=0 then raise exception 'Unexpected Bible heartbeat persistence';end if;
 execute replace(body,old,'set seconds=s.seconds,daily_seconds=s.daily_seconds,daily_date=s.daily_date,active_session=p_session,');
end $$;
revoke all on function public.bf_bible_streak_state(uuid),public.bf_bible_streak_claim(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bf_bible_streak_claim(uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
