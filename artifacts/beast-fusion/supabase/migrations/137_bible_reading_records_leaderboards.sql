begin;

alter table public.bf_bible_progress
  add column if not exists reading_total_seconds numeric(16,3) not null default 0 check (reading_total_seconds >= 0),
  add column if not exists reading_current_streak integer not null default 0 check (reading_current_streak >= 0),
  add column if not exists reading_best_streak integer not null default 0 check (reading_best_streak >= 0),
  add column if not exists reading_last_qualified_date date;

-- Preserve verifiable prior time from completed ten-minute claims. Old daily
-- reward streaks cycle at seven days, so only a current run can be seeded.
update public.bf_bible_progress
set reading_total_seconds = greatest(
      reading_total_seconds,
      successful_claims::numeric * 600 + greatest(seconds, daily_seconds)
    ),
    reading_current_streak = greatest(
      reading_current_streak,
      case
        when streak_last_claim in (
          (clock_timestamp() at time zone 'UTC')::date,
          (clock_timestamp() at time zone 'UTC')::date - 1
        ) then streak_day
        else 0
      end
    ),
    reading_best_streak = greatest(
      reading_best_streak,
      case
        when streak_last_claim in (
          (clock_timestamp() at time zone 'UTC')::date,
          (clock_timestamp() at time zone 'UTC')::date - 1
        ) then streak_day
        else 0
      end
    ),
    reading_last_qualified_date = coalesce(
      reading_last_qualified_date,
      case
        when streak_last_claim in (
          (clock_timestamp() at time zone 'UTC')::date,
          (clock_timestamp() at time zone 'UTC')::date - 1
        ) then streak_last_claim
        else null
      end
    );

create index if not exists bf_bible_progress_best_streak_idx
  on public.bf_bible_progress(reading_best_streak desc, user_id)
  where reading_best_streak > 0;
create index if not exists bf_bible_progress_total_time_idx
  on public.bf_bible_progress(reading_total_seconds desc, user_id)
  where reading_total_seconds > 0;

create table if not exists public.bf_bible_leaderboard_opt_in (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  show_public boolean not null default false,
  updated_at timestamptz not null default clock_timestamp()
);
alter table public.bf_bible_leaderboard_opt_in enable row level security;
revoke all on public.bf_bible_leaderboard_opt_in from public, anon, authenticated;
create index if not exists bf_bible_leaderboard_opt_in_public_idx
  on public.bf_bible_leaderboard_opt_in(user_id)
  where show_public;

create table if not exists public.bf_bible_leaderboard_cache (
  board_key text primary key check (board_key in ('best_streak', 'reading_time')),
  entries jsonb not null default '[]'::jsonb,
  refreshed_at timestamptz not null default 'epoch'::timestamptz
);
alter table public.bf_bible_leaderboard_cache enable row level security;
revoke all on public.bf_bible_leaderboard_cache from public, anon, authenticated;

create or replace function public.bf_bible_leaderboard_opt_in(p_user uuid, p_enabled boolean)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if p_user is null or p_enabled is null then raise exception 'Choose whether to appear on Bible Hub leaderboards'; end if;
  insert into public.bf_bible_leaderboard_opt_in(user_id, show_public)
    values (p_user, p_enabled)
    on conflict (user_id) do update
      set show_public=excluded.show_public, updated_at=clock_timestamp();
  return jsonb_build_object('show_on_leaderboards', p_enabled);
end
$$;

create or replace function public.bf_bible_leaderboards_state(p_user uuid)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  now_at timestamptz := clock_timestamp();
  refresh_needed boolean;
  best_entries jsonb;
  time_entries jsonb;
  best_row public.bf_bible_leaderboard_cache;
  time_row public.bf_bible_leaderboard_cache;
  best_public jsonb;
  time_public jsonb;
  personal public.bf_bible_progress;
  show_public boolean;
begin
  if p_user is null then raise exception 'Sign in to view Bible Hub records'; end if;
  insert into public.bf_bible_progress(user_id) values (p_user) on conflict do nothing;
  insert into public.bf_bible_leaderboard_cache(board_key) values ('best_streak'), ('reading_time')
    on conflict (board_key) do nothing;

  select bool_or(refreshed_at <= now_at - interval '12 hours')
    into refresh_needed
    from public.bf_bible_leaderboard_cache;
  if coalesce(refresh_needed, true) then
    perform pg_advisory_xact_lock(hashtextextended('bf-bible-leaderboards-refresh', 0));
    now_at := clock_timestamp();
    select bool_or(refreshed_at <= now_at - interval '12 hours')
      into refresh_needed
      from public.bf_bible_leaderboard_cache;

    if coalesce(refresh_needed, true) then
      select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', q.user_id, 'username', q.username, 'value', q.value
      ) order by q.place), '[]'::jsonb)
        into best_entries
        from (
          select p.id as user_id, p.username,
            b.reading_best_streak as value,
            row_number() over (order by b.reading_best_streak desc, p.id) as place
          from public.bf_bible_progress b
          join public.profiles p on p.id=b.user_id
          join public.bf_bible_leaderboard_opt_in o on o.user_id=b.user_id and o.show_public
          where b.reading_best_streak > 0 and nullif(trim(p.username), '') is not null
          order by b.reading_best_streak desc, p.id
          limit 100
        ) q;

      select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', q.user_id, 'username', q.username, 'value', q.value
      ) order by q.place), '[]'::jsonb)
        into time_entries
        from (
          select p.id as user_id, p.username,
            floor(b.reading_total_seconds)::bigint as value,
            row_number() over (order by b.reading_total_seconds desc, p.id) as place
          from public.bf_bible_progress b
          join public.profiles p on p.id=b.user_id
          join public.bf_bible_leaderboard_opt_in o on o.user_id=b.user_id and o.show_public
          where b.reading_total_seconds > 0 and nullif(trim(p.username), '') is not null
          order by b.reading_total_seconds desc, p.id
          limit 100
        ) q;

      update public.bf_bible_leaderboard_cache
        set entries=best_entries, refreshed_at=now_at
        where board_key='best_streak';
      update public.bf_bible_leaderboard_cache
        set entries=time_entries, refreshed_at=now_at
        where board_key='reading_time';
    end if;
  end if;

  select * into best_row from public.bf_bible_leaderboard_cache where board_key='best_streak';
  select * into time_row from public.bf_bible_leaderboard_cache where board_key='reading_time';
  select coalesce(o.show_public, false) into show_public
    from public.bf_bible_leaderboard_opt_in o where o.user_id=p_user;
  show_public := coalesce(show_public, false);
  select * into personal from public.bf_bible_progress where user_id=p_user;

  -- Filter consent again on every read, so opting out hides the account
  -- immediately even while the aggregate snapshot remains cached.
  select coalesce(jsonb_agg(jsonb_build_object(
    'rank', q.place, 'username', q.username, 'days', q.value
  ) order by q.place), '[]'::jsonb)
    into best_public
    from (
      select row_number() over (order by (e->>'value')::integer desc, e->>'user_id') as place,
        e->>'username' as username, (e->>'value')::integer as value
      from jsonb_array_elements(best_row.entries) as item(e)
      join public.bf_bible_leaderboard_opt_in o
        on o.user_id=(e->>'user_id')::uuid and o.show_public
      order by (e->>'value')::integer desc, e->>'user_id'
      limit 7
    ) q;

  select coalesce(jsonb_agg(jsonb_build_object(
    'rank', q.place, 'username', q.username, 'seconds', q.value
  ) order by q.place), '[]'::jsonb)
    into time_public
    from (
      select row_number() over (order by (e->>'value')::bigint desc, e->>'user_id') as place,
        e->>'username' as username, (e->>'value')::bigint as value
      from jsonb_array_elements(time_row.entries) as item(e)
      join public.bf_bible_leaderboard_opt_in o
        on o.user_id=(e->>'user_id')::uuid and o.show_public
      order by (e->>'value')::bigint desc, e->>'user_id'
      limit 7
    ) q;

  return jsonb_build_object(
    'personal', jsonb_build_object(
      'current_streak', case
        when personal.reading_last_qualified_date >= (clock_timestamp() at time zone 'UTC')::date - 1
          then personal.reading_current_streak
        else 0
      end,
      'best_streak', personal.reading_best_streak,
      'reading_seconds', floor(personal.reading_total_seconds)::bigint,
      'show_on_leaderboards', show_public
    ),
    'leaderboards', jsonb_build_object(
      'best_streak', jsonb_build_object('entries', best_public, 'updated_at', best_row.refreshed_at),
      'reading_time', jsonb_build_object('entries', time_public, 'updated_at', time_row.refreshed_at)
    )
  );
end
$$;

do $$
declare
  body text;
  old text;
  patched text;
begin
  body := pg_get_functiondef('public.bf_bible_heartbeat(uuid,uuid,boolean,boolean,boolean)'::regprocedure);
  if strpos(body, 's.reading_total_seconds:=s.reading_total_seconds+elapsed;')=0 then
    old := '  s.daily_seconds:=least(60,s.daily_seconds+daily_elapsed);';
    if strpos(body, old)=0 then raise exception 'Unexpected Bible heartbeat daily-time anchor'; end if;
    patched := old || chr(10) ||
      '  s.reading_total_seconds:=s.reading_total_seconds+elapsed;' || chr(10) ||
      '  if s.daily_seconds>=60 and s.reading_last_qualified_date is distinct from today then' || chr(10) ||
      '   s.reading_current_streak:=case when s.reading_last_qualified_date=today-1 then s.reading_current_streak+1 else 1 end;' || chr(10) ||
      '   s.reading_best_streak:=greatest(s.reading_best_streak,s.reading_current_streak);' || chr(10) ||
      '   s.reading_last_qualified_date:=today;' || chr(10) ||
      '  end if;';
    body := replace(body, old, patched);

    old := 'set seconds=s.seconds,daily_seconds=s.daily_seconds,daily_date=s.daily_date,active_session=p_session,';
    if strpos(body, old)=0 then raise exception 'Unexpected Bible heartbeat persistence anchor'; end if;
    patched := 'set seconds=s.seconds,daily_seconds=s.daily_seconds,daily_date=s.daily_date,' ||
      'reading_total_seconds=s.reading_total_seconds,reading_current_streak=s.reading_current_streak,' ||
      'reading_best_streak=s.reading_best_streak,reading_last_qualified_date=s.reading_last_qualified_date,' ||
      'active_session=p_session,';
    body := replace(body, old, patched);
    execute body;
  end if;
end
$$;

revoke all on function public.bf_bible_leaderboard_opt_in(uuid,boolean),
  public.bf_bible_leaderboards_state(uuid)
  from public, anon, authenticated;
grant execute on function public.bf_bible_leaderboard_opt_in(uuid,boolean),
  public.bf_bible_leaderboards_state(uuid) to service_role;

notify pgrst, 'reload schema';
commit;
