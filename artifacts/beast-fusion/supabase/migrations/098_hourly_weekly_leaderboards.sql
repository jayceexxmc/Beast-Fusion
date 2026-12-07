begin;

-- Keep result, coin, and Ranked win receipts immediate. Only aggregate weekly
-- standings are batched; the raw authoritative records remain available for
-- exact weekly settlement and recovery.
create table public.bf_ranked_weekly_entries(
 week_start date not null check(extract(isodow from week_start)=1),
 user_id uuid not null references public.profiles(id) on delete cascade,
 wins integer not null check(wins>0),
 last_win_at timestamptz not null,
 primary key(week_start,user_id)
);
create index bf_ranked_weekly_order
 on public.bf_ranked_weekly_entries(week_start,wins desc,last_win_at,user_id);
alter table public.bf_ranked_weekly_entries enable row level security;
revoke all on public.bf_ranked_weekly_entries from public,anon,authenticated;
grant all on public.bf_ranked_weekly_entries to service_role;

create table public.bf_weekly_leaderboard_refresh_state(
 singleton boolean primary key default true check(singleton),
 refreshed_at timestamptz
);
insert into public.bf_weekly_leaderboard_refresh_state values(true,null);
alter table public.bf_weekly_leaderboard_refresh_state enable row level security;
revoke all on public.bf_weekly_leaderboard_refresh_state from public,anon,authenticated;
grant all on public.bf_weekly_leaderboard_refresh_state to service_role;

-- Narrow time indexes keep each hourly aggregation bounded to the active week.
create index bf_coin_events_weekly_receipts
 on public.bf_coin_events(created_at,user_id)
 where kind='minigame' and amount>0
  and details->>'outcome'='win'
  and details->>'game' in('youknow','blackjack')
  and event_key like 'mini-result:%';
create index bf_minigame_weekly_wins
 on public.bf_minigame_records(game,completed_at,user_id)
 where outcome='win';

-- Result triggers now maintain only the small week marker needed by settlement.
-- They no longer serialize every match behind a shared week lock or rewrite
-- score rows for every result.
create or replace function public.bf_youknow_weekly_record() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare w date:=public.bf_ranked_week_start(new.created_at);
begin
 if w<(select first_week from public.bf_youknow_weekly_config) then return new;end if;
 -- Only serialize the final closing hour; normal play no longer takes this lock.
 if clock_timestamp()>=((w+7)::timestamp at time zone 'UTC')-interval '1 hour' then
  perform pg_advisory_xact_lock(hashtextextended('youknow-week:'||w,0));
 end if;
 insert into public.bf_youknow_weeks(week_start,settled_at) values(w,null) on conflict do nothing;
 if exists(select 1 from public.bf_youknow_weeks where week_start=w and settled_at is not null) then
  raise exception 'YouKnow week has settled; retry match finalization';
 end if;
 return new;
end $$;

create or replace function public.bf_minigame_weekly_record() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare w date:=public.bf_ranked_week_start(new.completed_at);
begin
 if new.game not in('blackjack','chess','checkers','beastdoku') or new.outcome<>'win'
  or w<(select first_week from public.bf_minigame_weekly_config) then return new;end if;
 if clock_timestamp()>=((w+7)::timestamp at time zone 'UTC')-interval '1 hour' then
  perform pg_advisory_xact_lock(hashtextextended('minigame-week:'||new.game||':'||w,0));
 end if;
 insert into public.bf_minigame_weeks(game,week_start,settled_at) values(new.game,w,null) on conflict do nothing;
 if exists(select 1 from public.bf_minigame_weeks where game=new.game and week_start=w and settled_at is not null) then
  raise exception 'Minigame week has settled; retry match finalization';
 end if;
 return new;
end $$;

create or replace function public.bf_minigame_weekly_blackjack_coin() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare w date:=public.bf_ranked_week_start(new.created_at);
begin
 if w<(select first_week from public.bf_minigame_weekly_config) then return new;end if;
 if clock_timestamp()>=((w+7)::timestamp at time zone 'UTC')-interval '1 hour' then
  perform pg_advisory_xact_lock(hashtextextended('minigame-week:blackjack:'||w,0));
 end if;
 insert into public.bf_minigame_weeks(game,week_start,settled_at) values('blackjack',w,null) on conflict do nothing;
 if exists(select 1 from public.bf_minigame_weeks where game='blackjack' and week_start=w and settled_at is not null) then
  raise exception 'Blackjack week has settled; retry match finalization';
 end if;
 return new;
end $$;

create or replace function public.bf_ranked_weekly_settle_guard() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare w date:=public.bf_ranked_week_start(new.completed_at);
begin
 if w<(select first_week from public.bf_ranked_weekly_schedule where singleton) then return new;end if;
 if clock_timestamp()>=((w+7)::timestamp at time zone 'UTC')-interval '1 hour' then
  perform pg_advisory_xact_lock(hashtextextended('bf-ranked-week:'||w,0));
  if exists(select 1 from public.bf_ranked_weeks where week_start=w) then
   raise exception 'Ranked week has settled; retry match finalization';
  end if;
 end if;
 return new;
end $$;
create trigger bf_ranked_weekly_settle_guard
 before insert on public.bf_ranked_wins
 for each row execute function public.bf_ranked_weekly_settle_guard();

create or replace function public.bf_weekly_leaderboards_refresh(p_force boolean default false)
returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare
 current_week date:=public.bf_ranked_week_start(clock_timestamp());
 first_week date;
 period record;
 game_name text;
 changed integer:=0;
 affected integer;
 last_refresh timestamptz;
begin
 -- Serialize periodic jobs across API instances, and make retries idempotent.
 perform pg_advisory_xact_lock(hashtextextended('bf-weekly-leaderboards-refresh',0));
 select refreshed_at into last_refresh
  from public.bf_weekly_leaderboard_refresh_state where singleton for update;
 if p_force is distinct from true and last_refresh is not null
  and last_refresh>clock_timestamp()-interval '1 hour' then return 0;end if;

 select c.first_week into first_week from public.bf_youknow_weekly_config c where c.singleton;
 if current_week>=first_week then
  insert into public.bf_youknow_weeks(week_start,settled_at) values(current_week,null) on conflict do nothing;
  for period in
   select week_start from public.bf_youknow_weeks
   where settled_at is null and week_start>=first_week and week_start<=current_week
   order by week_start
  loop
   insert into public.bf_youknow_weekly_entries(week_start,user_id,won_coins,wins,last_win_at)
   select period.week_start,e.user_id,sum(e.amount)::bigint,count(*)::integer,max(e.created_at)
   from public.bf_coin_events e
   join public.profiles p on p.id=e.user_id
   where e.created_at>=period.week_start::timestamp at time zone 'UTC'
    and e.created_at<(period.week_start+7)::timestamp at time zone 'UTC'
    and e.kind='minigame' and e.details->>'game'='youknow'
    and e.details->>'outcome'='win' and e.amount>0 and e.event_key like 'mini-result:%'
   group by e.user_id
   on conflict(week_start,user_id) do update set
    won_coins=excluded.won_coins,wins=excluded.wins,last_win_at=excluded.last_win_at
   where public.bf_youknow_weekly_entries.won_coins is distinct from excluded.won_coins
    or public.bf_youknow_weekly_entries.wins is distinct from excluded.wins
    or public.bf_youknow_weekly_entries.last_win_at is distinct from excluded.last_win_at;
   get diagnostics affected=row_count;
   changed:=changed+affected;
  end loop;
 end if;

 select c.first_week into first_week from public.bf_minigame_weekly_config c where c.singleton;
 if current_week>=first_week then
  foreach game_name in array array['blackjack','chess','checkers','beastdoku'] loop
   insert into public.bf_minigame_weeks(game,week_start,settled_at)
    values(game_name,current_week,null) on conflict do nothing;
   for period in
    select week_start from public.bf_minigame_weeks
    where game=game_name and settled_at is null and week_start>=first_week and week_start<=current_week
    order by week_start
   loop
    with win_totals as(
     select r.user_id,count(*)::integer wins,max(r.completed_at) last_win_at
     from public.bf_minigame_records r
     where r.game=game_name and r.outcome='win'
      and r.completed_at>=period.week_start::timestamp at time zone 'UTC'
      and r.completed_at<(period.week_start+7)::timestamp at time zone 'UTC'
     group by r.user_id
    ),coin_totals as(
     select e.user_id,sum(e.amount)::bigint won_coins,max(e.created_at) last_win_at
     from public.bf_coin_events e
     where game_name='blackjack' and e.created_at>=period.week_start::timestamp at time zone 'UTC'
      and e.created_at<(period.week_start+7)::timestamp at time zone 'UTC'
      and e.kind='minigame' and e.details->>'game'='blackjack'
      and e.details->>'outcome'='win' and e.amount>0 and e.event_key like 'mini-result:%'
     group by e.user_id
    )
    insert into public.bf_minigame_weekly_entries(game,week_start,user_id,wins,won_coins,last_win_at)
    select game_name,period.week_start,coalesce(w.user_id,c.user_id),
     coalesce(w.wins,0),coalesce(c.won_coins,0),
     greatest(coalesce(w.last_win_at,'-infinity'::timestamptz),coalesce(c.last_win_at,'-infinity'::timestamptz))
    from win_totals w full join coin_totals c using(user_id)
    on conflict(game,week_start,user_id) do update set
     wins=excluded.wins,won_coins=excluded.won_coins,last_win_at=excluded.last_win_at
    where public.bf_minigame_weekly_entries.wins is distinct from excluded.wins
     or public.bf_minigame_weekly_entries.won_coins is distinct from excluded.won_coins
     or public.bf_minigame_weekly_entries.last_win_at is distinct from excluded.last_win_at;
    get diagnostics affected=row_count;
    changed:=changed+affected;
   end loop;
  end loop;
 end if;

 -- Ranked league progress stays immediate in bf_ranked_wins. Only the public
 -- weekly top-100 snapshot is hourly; weekly prizes still rank raw receipts.
 select c.first_week into first_week from public.bf_ranked_weekly_schedule c where c.singleton;
 if current_week>=first_week and not exists(
  select 1 from public.bf_ranked_weeks where week_start=current_week
 ) then
  insert into public.bf_ranked_weekly_entries(week_start,user_id,wins,last_win_at)
   select current_week,w.user_id,count(*)::integer,max(w.completed_at)
   from public.bf_ranked_wins w join public.profiles p on p.id=w.user_id
   where w.completed_at>=current_week::timestamp at time zone 'UTC'
    and w.completed_at<(current_week+7)::timestamp at time zone 'UTC'
   group by w.user_id
   on conflict(week_start,user_id) do update set
    wins=excluded.wins,last_win_at=excluded.last_win_at
   where public.bf_ranked_weekly_entries.wins is distinct from excluded.wins
    or public.bf_ranked_weekly_entries.last_win_at is distinct from excluded.last_win_at;
  get diagnostics affected=row_count;
  changed:=changed+affected;
 end if;

 update public.bf_weekly_leaderboard_refresh_state set refreshed_at=clock_timestamp() where singleton;
 return changed;
end $$;

revoke all on function public.bf_weekly_leaderboards_refresh(boolean) from public,anon,authenticated;
grant execute on function public.bf_weekly_leaderboards_refresh(boolean) to service_role;

-- Reconcile from committed authoritative records before calculating any weekly
-- minigame prize. The one-hour close grace prevents awards from racing the batch.
do $patch$
declare def text;needle text;
begin
 def:=pg_get_functiondef('public.bf_youknow_weekly_settle()'::regprocedure);
 needle:=$n$<=clock_timestamp() order by week_start loop$n$;
 if strpos(def,needle)=0 then raise exception 'Unexpected YouKnow settlement schedule';end if;
 def:=replace(def,needle,$r$<=clock_timestamp()-interval '1 hour' order by week_start loop$r$);
 needle:=$n$perform pg_advisory_xact_lock(hashtextextended('youknow-week:'||w.week_start,0));$n$;
 if strpos(def,needle)=0 then raise exception 'Unexpected YouKnow settlement lock';end if;
 def:=replace(def,needle,needle||E'\n  perform public.bf_weekly_leaderboards_refresh(true);');
 execute def;

 def:=pg_get_functiondef('public.bf_minigame_weekly_settle()'::regprocedure);
 needle:=$n$<=clock_timestamp() order by week_start,game loop$n$;
 if strpos(def,needle)=0 then raise exception 'Unexpected minigame settlement schedule';end if;
 def:=replace(def,needle,$r$<=clock_timestamp()-interval '1 hour' order by week_start,game loop$r$);
 needle:=$n$perform pg_advisory_xact_lock(hashtextextended('minigame-week:'||w.game||':'||w.week_start,0));$n$;
 if strpos(def,needle)=0 then raise exception 'Unexpected minigame settlement lock';end if;
 def:=replace(def,needle,needle||E'\n  perform public.bf_weekly_leaderboards_refresh(true);');
 execute def;

 def:=pg_get_functiondef('public.bf_ranked_settle()'::regprocedure);
 needle:=$n$cutoff:=public.bf_ranked_week_start(clock_timestamp());$n$;
 if strpos(def,needle)=0 then raise exception 'Unexpected Ranked settlement cutoff';end if;
 def:=replace(def,needle,$r$cutoff:=public.bf_ranked_week_start(clock_timestamp()-interval '1 hour');$r$);
 needle:=$n$order by 1 limit 12 loop$n$;
 if strpos(def,needle)=0 then raise exception 'Unexpected Ranked settlement loop';end if;
 def:=replace(def,needle,$r$order by 1 limit 12 loop
  perform pg_advisory_xact_lock(hashtextextended('bf-ranked-week:'||wk,0));$r$);
 execute def;
end $patch$;

-- Point the Ranked public board at its hourly snapshot without delaying
-- lifetime wins, personal league progress, or exact-once milestone rewards.
do $patch$
declare def text;start_at integer;end_at integer;new_query text;needle text;
begin
 def:=pg_get_functiondef('public.bf_ranked_state()'::regprocedure);
 start_at:=strpos(def,'select row_number() over(order by count(*) desc,max(w.completed_at),w.user_id) position,w.user_id,p.username,p.username_effect,count(*) wins');
 end_at:=case when start_at>0 then start_at+strpos(substr(def,start_at),' limit 100)x;')-1 else 0 end;
 if start_at=0 or end_at<=start_at then raise exception 'Unexpected Ranked weekly leaderboard query';end if;
 new_query:=$query$
select row_number() over(order by w.wins desc,w.last_win_at,w.user_id) position,
  w.user_id,p.username,p.username_effect,w.wins
  from public.bf_ranked_weekly_entries w join public.profiles p on p.id=w.user_id
  where w.week_start=month_start
  order by w.wins desc,w.last_win_at,w.user_id limit 100)x;
$query$;
 def:=substr(def,1,start_at-1)||new_query||substr(def,end_at+length(' limit 100)x;'));
 needle:=$n$'payout_at',(month_start+7)::timestamp at time zone 'UTC',$n$;
 if strpos(def,needle)=0 then raise exception 'Unexpected Ranked payout time output';end if;
 def:=replace(def,needle,$r$'payout_at',((month_start+7)::timestamp at time zone 'UTC')+interval '1 hour',$r$);
 needle:=$n$'month',to_char(month_start,'YYYY-MM-DD'),'leaderboard',leaderboard,$n$;
 if strpos(def,needle)=0 then raise exception 'Unexpected Ranked leaderboard output';end if;
 def:=replace(def,needle,$r$'month',to_char(month_start,'YYYY-MM-DD'),'leaderboard_updated_at',
  (select refreshed_at from public.bf_weekly_leaderboard_refresh_state where singleton),'leaderboard',leaderboard,$r$);
 execute def;

 def:=pg_get_functiondef('public.bf_youknow_weekly_state(date)'::regprocedure);
 needle:=$n$'server_time',clock_timestamp(),$n$;
 if strpos(def,needle)=0 then raise exception 'Unexpected YouKnow state output';end if;
 execute replace(def,needle,$r$'server_time',clock_timestamp(),
  'standings_updated_at',coalesce((select settled_at from public.bf_youknow_weeks where week_start=w),
   (select refreshed_at from public.bf_weekly_leaderboard_refresh_state where singleton)),$r$);

 def:=pg_get_functiondef('public.bf_minigame_weekly_state(text,date)'::regprocedure);
 if strpos(def,needle)=0 then raise exception 'Unexpected minigame state output';end if;
 execute replace(def,needle,$r$'server_time',clock_timestamp(),
  'standings_updated_at',coalesce((select settled_at from public.bf_minigame_weeks where game=p_game and week_start=w),
   (select refreshed_at from public.bf_weekly_leaderboard_refresh_state where singleton)),$r$);
end $patch$;

-- Seed the current Ranked snapshot immediately so rollout does not blank the
-- leaderboard. The normal refresh cadence takes over from this point.
insert into public.bf_ranked_weekly_entries(week_start,user_id,wins,last_win_at)
select public.bf_ranked_week_start(w.completed_at),w.user_id,count(*)::integer,max(w.completed_at)
from public.bf_ranked_wins w
join public.profiles p on p.id=w.user_id
where public.bf_ranked_week_start(w.completed_at)=public.bf_ranked_week_start(clock_timestamp())
group by 1,2
on conflict(week_start,user_id) do update set wins=excluded.wins,last_win_at=excluded.last_win_at;

select public.bf_weekly_leaderboards_refresh(true);

revoke all on function public.bf_youknow_weekly_record(),
 public.bf_minigame_weekly_record(),public.bf_minigame_weekly_blackjack_coin(),
 public.bf_ranked_weekly_settle_guard() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
