begin;

-- Keep the selected difficulty on each result so Connect Four can be separated
-- even after its completed room is no longer available.
alter table public.bf_minigame_records add column if not exists difficulty text;

update public.bf_minigame_records
set difficulty=mode
where game in ('chess','checkers','beastdoku') and difficulty is null;

alter table public.bf_minigame_weeks drop constraint bf_minigame_weeks_game_check;
alter table public.bf_minigame_weeks add constraint bf_minigame_weeks_game_check
  check (game in (
    'blackjack','chess','checkers','beastdoku','animalquiz','connect_four','bibletrivia',
    'chess_easy','chess_normal','chess_hard',
    'checkers_easy','checkers_normal','checkers_hard',
    'beastdoku_easiest','beastdoku_easy','beastdoku_normal',
    'connect_four_easy','connect_four_normal','connect_four_hard','connect_four_online'
  ));

-- New Connect Four difficulty boards start at rollout; older wins stay in
-- their already-settled combined history and are not backfilled.
create table public.bf_connect_four_weekly_difficulty_schedule(
  singleton boolean primary key default true check(singleton),
  starts_at timestamptz not null
);
insert into public.bf_connect_four_weekly_difficulty_schedule(singleton,starts_at)
values(true,clock_timestamp());
alter table public.bf_connect_four_weekly_difficulty_schedule enable row level security;
revoke all on public.bf_connect_four_weekly_difficulty_schedule from public,anon,authenticated;

create or replace function public.bf_minigame_weekly_board_key(
  p_game text,p_mode text,p_difficulty text,p_match_id uuid
) returns text
language plpgsql stable security definer
set search_path=public,pg_temp
as $$
declare
  v_difficulty text := coalesce(nullif(lower(btrim(p_difficulty)),''),nullif(lower(btrim(p_mode)),''));
  v_room_mode text;
  v_room_difficulty text;
  v_has_bot boolean;
begin
  if p_game in ('chess','checkers') then
    if v_difficulty in ('easy','normal','hard') then return p_game||'_'||v_difficulty; end if;
    return null;
  elsif p_game='beastdoku' then
    if v_difficulty in ('easiest','easy','normal') then return p_game||'_'||v_difficulty; end if;
    return null;
  elsif p_game='connect_four' then
    select room.mode,room.connect_four_difficulty,
      exists(select 1 from public.bf_mini_seats seat where seat.room_id=room.id and seat.is_bot)
    into v_room_mode,v_room_difficulty,v_has_bot
    from public.bf_mini_rooms room where room.id=p_match_id;
    if coalesce(v_has_bot,false) then
      v_difficulty:=coalesce(nullif(lower(btrim(p_difficulty)),''),nullif(lower(btrim(v_room_difficulty)),''),'normal');
      if v_difficulty in ('easy','normal','hard') then return 'connect_four_'||v_difficulty; end if;
      return 'connect_four_normal';
    end if;
    if v_room_mode is not null then return 'connect_four_online'; end if;
    if v_difficulty in ('easy','normal','hard') then return 'connect_four_'||v_difficulty; end if;
    return 'connect_four_online';
  end if;
  return null;
end $$;

create or replace function public.bf_minigame_weekly_board_title(p_game text) returns text
language sql immutable
set search_path=public,pg_temp
as $$
  select case p_game
    when 'blackjack' then 'Blackjack'
    when 'animalquiz' then 'Animal Art Quiz'
    when 'bibletrivia' then 'Bible Trivia'
    when 'chess_easy' then 'Chess · Easy'
    when 'chess_normal' then 'Chess · Normal'
    when 'chess_hard' then 'Chess · Hard'
    when 'checkers_easy' then 'Checkers · Easy'
    when 'checkers_normal' then 'Checkers · Normal'
    when 'checkers_hard' then 'Checkers · Hard'
    when 'beastdoku_easiest' then 'Beastdoku · Easiest'
    when 'beastdoku_easy' then 'Beastdoku · Easy'
    when 'beastdoku_normal' then 'Beastdoku · Normal'
    when 'connect_four_easy' then 'Connect Four · Easy'
    when 'connect_four_normal' then 'Connect Four · Normal'
    when 'connect_four_hard' then 'Connect Four · Hard'
    when 'connect_four_online' then 'Connect Four · Multiplayer'
    when 'chess' then 'Chess · Combined history'
    when 'checkers' then 'Checkers · Combined history'
    when 'beastdoku' then 'Beastdoku · Combined history'
    when 'connect_four' then 'Connect Four · Combined history'
    else 'Minigame'
  end
$$;

create or replace function public.bf_minigame_weekly_refresh_difficulties() returns integer
language plpgsql security definer
set search_path=public,pg_temp
set TimeZone='America/New_York'
as $$
declare
  current_week date:=public.bf_ranked_week_start(clock_timestamp());
  first_week date;
  period record;
  board_name text;
  affected integer;
  changed integer:=0;
begin
  select c.first_week into first_week
  from public.bf_minigame_weekly_config c where c.singleton;
  if current_week<first_week then return 0; end if;

  for period in
    select p.week_start from (
      select current_week as week_start
      union
      select w.week_start
      from public.bf_minigame_weeks w
      where w.game in ('chess','checkers','beastdoku','connect_four',
        'chess_easy','chess_normal','chess_hard','checkers_easy','checkers_normal','checkers_hard',
        'beastdoku_easiest','beastdoku_easy','beastdoku_normal',
        'connect_four_easy','connect_four_normal','connect_four_hard','connect_four_online')
        and w.settled_at is null
        and w.week_start>=first_week and w.week_start<=current_week
    ) p
    order by p.week_start
  loop
    foreach board_name in array array[
      'chess_easy','chess_normal','chess_hard',
      'checkers_easy','checkers_normal','checkers_hard',
      'beastdoku_easiest','beastdoku_easy','beastdoku_normal',
      'connect_four_easy','connect_four_normal','connect_four_hard','connect_four_online'
    ] loop
      insert into public.bf_minigame_weeks(game,week_start,settled_at)
      values(board_name,period.week_start,null) on conflict do nothing;
    end loop;

    with win_totals as (
      select public.bf_minigame_weekly_board_key(r.game,r.mode,r.difficulty,r.match_id) as board_key,
        r.user_id,count(*)::integer as wins,max(r.completed_at) as last_win_at
      from public.bf_minigame_records r
      where r.game in ('chess','checkers','beastdoku','connect_four')
        and r.outcome='win'
        and (r.game<>'connect_four' or r.completed_at>=(
          select starts_at from public.bf_connect_four_weekly_difficulty_schedule where singleton
        ))
        and r.completed_at>=period.week_start::timestamp at time zone 'America/New_York'
        and r.completed_at<(period.week_start+7)::timestamp at time zone 'America/New_York'
      group by public.bf_minigame_weekly_board_key(r.game,r.mode,r.difficulty,r.match_id),r.user_id
      having public.bf_minigame_weekly_board_key(r.game,r.mode,r.difficulty,r.match_id) is not null
    )
    insert into public.bf_minigame_weekly_entries(game,week_start,user_id,wins,won_coins,last_win_at)
    select board_key,period.week_start,user_id,wins,0,last_win_at from win_totals
    on conflict(game,week_start,user_id) do update set
      wins=excluded.wins,won_coins=0,last_win_at=excluded.last_win_at
    where public.bf_minigame_weekly_entries.wins is distinct from excluded.wins
      or public.bf_minigame_weekly_entries.won_coins is distinct from 0
      or public.bf_minigame_weekly_entries.last_win_at is distinct from excluded.last_win_at;
    get diagnostics affected=row_count;
    changed:=changed+affected;
  end loop;
  return changed;
end $$;

-- Continue collecting Connect Four's difficulty at match completion.
do $patch$
declare body text;needle text;
begin
  body:=pg_get_functiondef('public.bf_record_minigame_results()'::regprocedure);
  needle:=$old$insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)$old$;
  if strpos(body,needle)=0 then raise exception 'Unexpected minigame result recorder columns'; end if;
  body:=replace(body,needle,$new$insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at,difficulty)$new$);
  needle:=$old$new.id,result->>'outcome',clock_timestamp()$old$;
  if strpos(body,needle)=0 then raise exception 'Unexpected minigame result recorder values'; end if;
  body:=replace(body,needle,$new$new.id,result->>'outcome',clock_timestamp(),case when new.game='connect_four' then new.connect_four_difficulty end$new$);
  execute body;

  body:=pg_get_functiondef('public.bf_record_solo_minigame_result()'::regprocedure);
  needle:=$old$insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)$old$;
  if strpos(body,needle)=0 then raise exception 'Unexpected solo result recorder columns'; end if;
  body:=replace(body,needle,$new$insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at,difficulty)$new$);
  needle:=$old$values(new.user_id,g,new.difficulty,new.id,o,ended) on conflict do nothing;$old$;
  if strpos(body,needle)=0 then raise exception 'Unexpected solo result recorder values'; end if;
  body:=replace(body,needle,$new$values(new.user_id,g,new.difficulty,new.id,o,ended,new.difficulty) on conflict do nothing;$new$);
  execute body;
end $patch$;

-- Rebuild the in-progress combined boards as separate difficulty boards.
do $migration$
begin
  if exists (
    select 1 from public.bf_minigame_weekly_prizes p
    join public.bf_minigame_weeks w using(game,week_start)
    where w.game in ('chess','checkers','beastdoku','connect_four')
      and w.settled_at is null
  ) then
    raise exception 'Unsettled difficulty boards already have prizes; stop and reconcile before splitting';
  end if;
end $migration$;

delete from public.bf_minigame_weekly_entries e
using public.bf_minigame_weeks w
where e.game in ('chess','checkers','beastdoku','connect_four')
  and w.game=e.game and w.week_start=e.week_start
  and w.settled_at is null;

delete from public.bf_minigame_weeks
where game in ('chess','checkers','beastdoku','connect_four')
  and settled_at is null;

create or replace function public.bf_minigame_weekly_record() returns trigger
language plpgsql security definer
set search_path=public,pg_temp
set TimeZone='America/New_York'
as $$
declare
  w date:=public.bf_ranked_week_start(new.completed_at);
  board_key text;
begin
  if new.game='blackjack' then
    board_key:='blackjack';
  elsif new.game in ('chess','checkers','beastdoku','connect_four') then
    board_key:=public.bf_minigame_weekly_board_key(new.game,new.mode,new.difficulty,new.match_id);
  else
    return new;
  end if;
  if board_key is null or w<(select first_week from public.bf_minigame_weekly_config) then return new; end if;
  if clock_timestamp()>=((w+7)::timestamp at time zone 'America/New_York')-interval '1 hour' then
    perform pg_advisory_xact_lock(hashtextextended('minigame-week:'||board_key||':'||w,0));
  end if;
  insert into public.bf_minigame_weeks(game,week_start,settled_at)
  values(board_key,w,null) on conflict do nothing;
  if exists(select 1 from public.bf_minigame_weeks where game=board_key and week_start=w and settled_at is not null) then
    raise exception 'Minigame week has settled; retry match finalization';
  end if;
  return new;
end $$;

-- Keep the existing Blackjack aggregation; difficulty boards use their source
-- result records instead of the old combined game totals.
do $patch$
declare body text;needle text;
begin
  body:=pg_get_functiondef('public.bf_weekly_leaderboards_refresh(boolean)'::regprocedure);
  needle:=$old$array['blackjack','chess','checkers','beastdoku','connect_four']$old$;
  if strpos(body,needle)=0 then raise exception 'Unexpected weekly minigame refresh list'; end if;
  body:=replace(body,needle,$new$array['blackjack']$new$);
  needle:=$old$ -- Ranked league progress stays immediate in bf_ranked_wins.$old$;
  if strpos(body,needle)=0 then raise exception 'Unexpected weekly refresh insertion point'; end if;
  body:=replace(body,needle,E' perform public.bf_minigame_weekly_refresh_difficulties();\n\n'||needle);
  execute body;
end $patch$;

-- The state RPC uses the board key as its game identifier. Old keys remain
-- available for already-settled combined-history weeks.
do $patch$
declare body text;needle text;
begin
  body:=pg_get_functiondef('public.bf_minigame_weekly_state(text,date)'::regprocedure);
  needle:=$old$p_game not in('blackjack','chess','checkers','beastdoku','animalquiz','connect_four','bibletrivia')$old$;
  if strpos(body,needle)=0 then raise exception 'Unexpected weekly board validation'; end if;
  body:=replace(body,needle,$new$p_game not in(
    'blackjack','chess','checkers','beastdoku','animalquiz','connect_four','bibletrivia',
    'chess_easy','chess_normal','chess_hard','checkers_easy','checkers_normal','checkers_hard',
    'beastdoku_easiest','beastdoku_easy','beastdoku_normal',
    'connect_four_easy','connect_four_normal','connect_four_hard','connect_four_online'
  )$new$);
  execute body;
end $patch$;

-- Current and unsettled results are re-counted from authoritative match
-- records, then hourly refreshes keep the separate boards current.
select public.bf_weekly_leaderboards_refresh(true);

revoke all on function public.bf_minigame_weekly_board_key(text,text,text,uuid),
  public.bf_minigame_weekly_board_title(text),
  public.bf_minigame_weekly_refresh_difficulties() from public,anon,authenticated;
grant execute on function public.bf_minigame_weekly_refresh_difficulties() to service_role;
notify pgrst,'reload schema';
commit;
