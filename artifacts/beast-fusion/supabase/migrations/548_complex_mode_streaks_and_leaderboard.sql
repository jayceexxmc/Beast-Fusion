begin;

create table if not exists public.bf_complex_mode_streaks (
  user_id uuid primary key references auth.users(id) on delete cascade,
  current_streak integer not null default 0 check (current_streak >= 0),
  best_streak integer not null default 0 check (best_streak >= current_streak),
  updated_at timestamptz not null default clock_timestamp()
);

create table if not exists public.bf_complex_weekly_wins (
  user_id uuid not null references auth.users(id) on delete cascade,
  week_start date not null,
  wins integer not null default 0 check (wins >= 0),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, week_start)
);
create index if not exists bf_complex_weekly_wins_board_idx
  on public.bf_complex_weekly_wins (week_start, wins desc, updated_at, user_id);

create table if not exists public.bf_complex_match_rewards (
  match_id uuid not null references public.bf_complex_matches(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  outcome text not null check (outcome in ('win', 'loss', 'draw')),
  current_streak integer not null default 0 check (current_streak >= 0),
  base_streak_bonus integer not null default 0 check (base_streak_bonus >= 0),
  streak_bonus integer not null default 0 check (streak_bonus >= 0),
  weekend_multiplier integer not null default 1 check (weekend_multiplier in (1, 2)),
  created_at timestamptz not null default clock_timestamp(),
  primary key (match_id, user_id)
);

alter table public.bf_complex_mode_streaks enable row level security;
alter table public.bf_complex_weekly_wins enable row level security;
alter table public.bf_complex_match_rewards enable row level security;
revoke all on public.bf_complex_mode_streaks, public.bf_complex_weekly_wins,
  public.bf_complex_match_rewards from public, anon, authenticated;
grant all on public.bf_complex_mode_streaks, public.bf_complex_weekly_wins,
  public.bf_complex_match_rewards to service_role;

create or replace function public.bf_complex_settle_completed_match(p_match uuid, p_winner uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_match public.bf_complex_matches;
  v_week_start date;
  v_streak integer := 0;
  v_base_bonus integer := 0;
  v_awarded_bonus integer := 0;
  v_weekend_multiplier integer := 1;
begin
  select * into v_match
  from public.bf_complex_matches
  where id = p_match
  for update;

  if not found or v_match.status <> 'complete' then
    raise exception 'Complex Mode match is not complete.';
  end if;
  if p_winner is not null and p_winner not in (v_match.host_user_id, v_match.guest_user_id) then
    raise exception 'Complex Mode winner is not a match participant.';
  end if;
  if exists (select 1 from public.bf_complex_match_rewards where match_id = p_match) then
    return;
  end if;

  insert into public.bf_complex_mode_streaks (user_id)
  values (v_match.host_user_id), (v_match.guest_user_id)
  on conflict (user_id) do nothing;
  perform 1
  from public.bf_complex_mode_streaks
  where user_id in (v_match.host_user_id, v_match.guest_user_id)
  order by user_id
  for update;

  if p_winner is null then
    update public.bf_complex_mode_streaks
    set current_streak = 0, updated_at = clock_timestamp()
    where user_id in (v_match.host_user_id, v_match.guest_user_id);

    insert into public.bf_complex_match_rewards (match_id, user_id, outcome, current_streak)
    values
      (p_match, v_match.host_user_id, 'draw', 0),
      (p_match, v_match.guest_user_id, 'draw', 0);
    return;
  end if;

  update public.bf_complex_mode_streaks
  set current_streak = current_streak + 1,
      best_streak = greatest(best_streak, current_streak + 1),
      updated_at = clock_timestamp()
  where user_id = p_winner
  returning current_streak into v_streak;

  update public.bf_complex_mode_streaks
  set current_streak = 0, updated_at = clock_timestamp()
  where user_id = case
    when p_winner = v_match.host_user_id then v_match.guest_user_id
    else v_match.host_user_id
  end;

  v_week_start := public.bf_ranked_week_start(v_match.updated_at);
  insert into public.bf_complex_weekly_wins (user_id, week_start, wins)
  values (p_winner, v_week_start, 1)
  on conflict (user_id, week_start) do update
    set wins = public.bf_complex_weekly_wins.wins + 1,
        updated_at = clock_timestamp();

  v_base_bonus := v_streak * 5;
  v_weekend_multiplier := case
    when public.bf_is_double_reward_weekend(clock_timestamp()) then 2
    else 1
  end;
  v_awarded_bonus := v_base_bonus * v_weekend_multiplier;

  perform public.bf_credit_coins(
    p_winner,
    'complex-streak:' || p_match::text,
    'match',
    v_awarded_bonus::bigint,
    jsonb_build_object(
      'mode', 'complex',
      'match_id', p_match,
      'outcome', 'win',
      'win_streak', v_streak,
      'streak_bonus', v_base_bonus,
      'fixed_coin_reward', true,
      'base_coin_reward', v_base_bonus,
      'weekend_reward_multiplier', v_weekend_multiplier
    )
  );

  insert into public.bf_complex_match_rewards (
    match_id, user_id, outcome, current_streak, base_streak_bonus, streak_bonus, weekend_multiplier
  )
  values
    (p_match, p_winner, 'win', v_streak, v_base_bonus, v_awarded_bonus, v_weekend_multiplier),
    (
      p_match,
      case when p_winner = v_match.host_user_id then v_match.guest_user_id else v_match.host_user_id end,
      'loss',
      0,
      0,
      0,
      1
    );
end;
$$;

create or replace function public.bf_complex_mode_state()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_current integer := 0;
  v_best integer := 0;
  v_week_start date;
  v_position bigint;
  v_leaderboard jsonb;
begin
  if v_user is null then raise exception 'Sign in to view Complex Mode standings.'; end if;

  select current_streak, best_streak
  into v_current, v_best
  from public.bf_complex_mode_streaks
  where user_id = v_user;
  v_current := coalesce(v_current, 0);
  v_best := coalesce(v_best, 0);
  v_week_start := public.bf_ranked_week_start(clock_timestamp());

  with ranked as (
    select
      row_number() over (order by w.wins desc, w.updated_at, w.user_id) as position,
      w.user_id,
      p.username,
      w.wins
    from public.bf_complex_weekly_wins w
    join public.profiles p on p.id = w.user_id
    where w.week_start = v_week_start
  )
  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'position', position,
          'user_id', user_id,
          'username', username,
          'wins', wins
        ) order by position
      ) filter (where position <= 100),
      '[]'::jsonb
    ),
    max(position) filter (where user_id = v_user)
  into v_leaderboard, v_position
  from ranked;

  return jsonb_build_object(
    'current_streak', v_current,
    'best_streak', v_best,
    'next_bonus', (v_current + 1) * 5,
    'week_start', v_week_start,
    'own_position', v_position,
    'leaderboard', v_leaderboard
  );
end;
$$;

create or replace function public.bf_complex_match_load(p_user uuid, p_match uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_match public.bf_complex_matches;
  v_reward jsonb;
begin
  select * into v_match
  from public.bf_complex_matches m
  where m.id = p_match and (m.host_user_id = p_user or m.guest_user_id = p_user);
  if not found then raise exception 'Complex Mode match not found.'; end if;

  select jsonb_build_object(
    'outcome', outcome,
    'current_streak', current_streak,
    'base_streak_bonus', base_streak_bonus,
    'streak_bonus', streak_bonus,
    'weekend_multiplier', weekend_multiplier
  )
  into v_reward
  from public.bf_complex_match_rewards
  where match_id = p_match and user_id = p_user;

  return to_jsonb(v_match) || jsonb_build_object('reward', v_reward);
end;
$$;

create or replace function public.bf_complex_match_commit_resolution(
  p_user uuid, p_match uuid, p_version integer, p_state jsonb, p_events jsonb, p_status text, p_winner uuid
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_status not in ('planning', 'complete') or jsonb_typeof(p_events) <> 'array' then
    raise exception 'Invalid resolution result.';
  end if;
  if p_status = 'complete' and p_winner is not null and not exists (
    select 1
    from public.bf_complex_matches
    where id = p_match and p_winner in (host_user_id, guest_user_id)
  ) then
    raise exception 'Complex Mode winner is not a match participant.';
  end if;

  update public.bf_complex_matches
  set state = p_state, last_events = p_events, status = p_status, winner_user_id = p_winner,
      host_plan = null, guest_plan = null, version = version + 1, updated_at = now()
  where id = p_match and version = p_version and status = 'resolving'
    and (host_user_id = p_user or guest_user_id = p_user);
  if not found then return false; end if;

  if p_status = 'complete' then
    perform public.bf_complex_settle_completed_match(p_match, p_winner);
  end if;
  return true;
end;
$$;

create or replace function public.bf_complex_match_forfeit(p_user uuid, p_match uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_match public.bf_complex_matches;
begin
  select * into v_match
  from public.bf_complex_matches m
  where m.id = p_match
  for update;
  if not found or (v_match.host_user_id <> p_user and v_match.guest_user_id <> p_user) then
    raise exception 'Complex Mode match not found.';
  end if;
  if v_match.status in ('complete', 'forfeited') then raise exception 'This match is already over.'; end if;

  insert into public.bf_complex_mode_streaks (user_id)
  values (p_user)
  on conflict (user_id) do nothing;
  update public.bf_complex_mode_streaks
  set current_streak = 0, updated_at = clock_timestamp()
  where user_id = p_user;

  update public.bf_complex_matches
  set status = 'forfeited',
      state = case when state is null then null else jsonb_set(
        jsonb_set(state, '{phase}', '"complete"'::jsonb, true),
        '{winnerUserId}', to_jsonb(case when host_user_id = p_user then guest_user_id else host_user_id end), true
      ) end,
      winner_user_id = case when host_user_id = p_user then guest_user_id else host_user_id end,
      host_plan = null, guest_plan = null, version = version + 1, updated_at = now()
  where id = p_match
  returning * into v_match;

  return jsonb_build_object(
    'status', v_match.status,
    'winner_user_id', v_match.winner_user_id,
    'version', v_match.version
  );
end;
$$;

revoke all on function public.bf_complex_settle_completed_match(uuid, uuid) from public, anon, authenticated;
revoke all on function public.bf_complex_mode_state() from public, anon;
revoke all on function public.bf_complex_match_load(uuid, uuid) from public, anon, authenticated;
revoke all on function public.bf_complex_match_commit_resolution(uuid, uuid, integer, jsonb, jsonb, text, uuid) from public, anon, authenticated;
revoke all on function public.bf_complex_match_forfeit(uuid, uuid) from public, anon, authenticated;
grant execute on function public.bf_complex_mode_state() to authenticated;
grant execute on function public.bf_complex_match_load(uuid, uuid) to service_role;
grant execute on function public.bf_complex_match_commit_resolution(uuid, uuid, integer, jsonb, jsonb, text, uuid) to service_role;
grant execute on function public.bf_complex_match_forfeit(uuid, uuid) to service_role;

select pg_notify('pgrst', 'reload schema');
commit;
