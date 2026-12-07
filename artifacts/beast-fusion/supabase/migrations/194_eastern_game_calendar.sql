begin;
set local lock_timeout='5s';
-- Calendar boundaries use U.S. Eastern time, including EST/EDT. Absolute
-- timestamps, durations, hourly market seeds/receipt IDs and raid tick buckets
-- remain unchanged. In particular, do not localize hourly idempotency keys:
-- the repeated autumn 1 AM must still represent two distinct real hours.
create function public.bf_game_day(p_at timestamptz default clock_timestamp()) returns date
language sql stable set search_path=public,pg_temp as $$
 select (p_at at time zone 'America/New_York')::date
$$;
create function public.bf_game_midnight(p_day date) returns timestamptz
language sql immutable set search_path=public,pg_temp as $$
 select p_day::timestamp at time zone 'America/New_York'
$$;
revoke all on function public.bf_game_day(timestamptz),public.bf_game_midnight(date) from public,anon;
grant execute on function public.bf_game_day(timestamptz),public.bf_game_midnight(date) to authenticated,service_role;

-- Retain each existing event's original calendar. An Eastern week can contain
-- 167 or 169 real hours, so a session-dependent "starts_at + 7 days" check
-- cannot validate both legacy UTC events and new Eastern events correctly.
alter table public.bf_raid_events
 add column calendar_timezone text not null default 'UTC';
alter table public.bf_raid_events alter column calendar_timezone set default 'America/New_York';
alter table public.bf_raid_events
 add constraint bf_raid_calendar_timezone_check check(calendar_timezone in('UTC','America/New_York')),
 drop constraint bf_raid_events_starts_at_check,
 drop constraint bf_raid_events_check;
alter table public.bf_raid_events
 add constraint bf_raid_events_starts_at_check check(
  extract(isodow from starts_at at time zone calendar_timezone)=1 and
  (starts_at at time zone calendar_timezone)::time='00:00:00'::time),
 add constraint bf_raid_events_check check(
  ends_at=((starts_at at time zone calendar_timezone)+interval '7 days') at time zone calendar_timezone);

do $freeze$
declare definition text;
begin
 definition:=pg_get_functiondef('public.bf_raid_freeze()'::regprocedure);
 if position('new.starts_at,new.ends_at,new.boss' in definition)=0
  or position('old.starts_at,old.ends_at,old.boss' in definition)=0 then
  raise exception 'Expected existing raid configuration freeze guard';
 end if;
 definition:=replace(definition,'new.starts_at,new.ends_at,new.boss','new.calendar_timezone,new.starts_at,new.ends_at,new.boss');
 definition:=replace(definition,'old.starts_at,old.ends_at,old.boss','old.calendar_timezone,old.starts_at,old.ends_at,old.boss');
 execute definition;
end $freeze$;

do $calendar$
declare fn record;definition text;names text[]:=array[
 'bf_admin_raid_save','bf_bible_heartbeat','bf_bible_leaderboards_state',
 'bf_bible_streak_claim','bf_bible_streak_state','bf_daily_fusion_discoveries',
 'bf_daily_spinner_claim','bf_economy_action_base','bf_economy_state_base',
 'bf_market_mythic_daily_price','bf_minigame_league_record','bf_minigame_league_state',
 'bf_minigame_weekly_blackjack_coin','bf_minigame_weekly_record',
 'bf_minigame_weekly_settle','bf_minigame_weekly_state','bf_ranked_settle',
 'bf_ranked_state_before_temporary_effects','bf_ranked_week_start',
 'bf_ranked_weekly_settle_guard','bf_supporter_claim','bf_supporter_state',
 'bf_weekly_leaderboards_refresh','bf_weekly_raffle_admin_gift',
 'bf_weekly_raffle_buy_tickets','bf_weekly_raffle_claim_daily',
 'bf_weekly_raffle_settle','bf_weekly_raffle_state','bf_youknow_weekly_record',
 'bf_youknow_weekly_settle','bf_youknow_weekly_state'
];patched integer:=0;
begin
 for fn in select p.oid,p.proname from pg_proc p
  where p.pronamespace='public'::regnamespace and p.proname=any(names) loop
  definition:=pg_get_functiondef(fn.oid);
  if definition !~ '\mUTC\M' then raise exception 'Expected UTC calendar definition: %',fn.proname;end if;
  definition:=replace(definition,'''UTC''','''America/New_York''');
  -- A timestamp in an error message must report its real EST/EDT abbreviation.
  definition:=replace(definition,'"UTC"','TZ');
  definition:=regexp_replace(definition,'\mUTC\M','Eastern','g');
  if fn.proname='bf_admin_raid_save' then
   if position('update public.bf_raid_events set starts_at=w,' in definition)=0 then
    raise exception 'Expected admin raid schedule update';
   end if;
   definition:=replace(definition,'update public.bf_raid_events set starts_at=w,',
    'update public.bf_raid_events set calendar_timezone=''America/New_York'',starts_at=w,');
  end if;
  if fn.proname='bf_weekly_raffle_state' then
   if position('''week_end'',current_week+7,' in definition)=0 then
    raise exception 'Expected raffle calendar-date response';
   end if;
   definition:=replace(definition,'''week_end'',current_week+7,',
    '''week_end'',current_week+7,''week_end_at'',public.bf_game_midnight(current_week+7),');
  end if;
  execute definition;
  execute format('alter function %s set timezone to %L',fn.oid::regprocedure,'America/New_York');
  patched:=patched+1;
 end loop;
 if patched<>cardinality(names) then raise exception 'Expected % calendar routines, found %',cardinality(names),patched;end if;
end $calendar$;
alter table public.bf_bible_progress alter column daily_date
 set default ((clock_timestamp() at time zone 'America/New_York')::date);

-- Future legacy raids were scheduled for Monday midnight UTC. Translate only
-- those not yet started; never change an active/completed event's actual times.
update public.bf_raid_events set
 calendar_timezone='America/New_York',
 starts_at=(starts_at at time zone 'UTC') at time zone 'America/New_York',
 ends_at=(ends_at at time zone 'UTC') at time zone 'America/New_York',
 last_tick_at=(last_tick_at at time zone 'UTC') at time zone 'America/New_York'
where starts_at>clock_timestamp() and status in('draft','published')
 and extract(isodow from starts_at at time zone 'UTC')=1
 and (starts_at at time zone 'UTC')::time='00:00:00'::time;
-- Keep all previously settled prizes, receipts and claims intact. Existing
-- date-key uniqueness continues preventing duplicate payments across cutover.
notify pgrst,'reload schema';
commit;
