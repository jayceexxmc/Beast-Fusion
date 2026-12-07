begin;
set local lock_timeout = '5s';

create or replace function public.bf_community_weekly_coin_prize_event(p_event_key text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.bf_coin_events c
    left join public.bf_inbox_messages m
      on m.id = case
        when c.details->>'message_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then (c.details->>'message_id')::uuid
        else null
      end
    where c.id = case
      when p_event_key ~* '^coin-event:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then substring(p_event_key from 12)::uuid
      else null
    end
      and (
        c.event_key like 'ranked-week:%'
        or c.event_key like 'weekly-raffle:%'
        or c.details ? 'ranked_week'
        or m.request_payload->>'source' in ('minigame_weekly', 'youknow_weekly')
      )
  );
$$;
revoke all on function public.bf_community_weekly_coin_prize_event(text)
  from public, anon, authenticated;

create or replace function public.bf_community_weekly_goal_progress(p_metric text, p_week_start date)
returns bigint
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(e.amount), 0)::bigint
  from public.bf_quest_events e
  where e.event_kind = p_metric
    and e.occurred_at >= (p_week_start::timestamp at time zone 'America/New_York')
    and e.occurred_at < ((p_week_start + 7)::timestamp at time zone 'America/New_York')
    and (
      p_metric is distinct from 'coins_gained'
      or not public.bf_community_weekly_coin_prize_event(e.event_key)
    )
$$;

create or replace function public.bf_community_weekly_goal_capture_event()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  event_week date := date_trunc('week', new.occurred_at at time zone 'America/New_York')::date;
  created_goal_ids uuid[] := '{}'::uuid[];
begin
  if new.event_kind not in (
    'cards_collected',
    'coins_gained',
    'coins_spent',
    'minigames_played',
    'battles_played',
    'fusions_created',
    'crates_opened'
  ) then
    return new;
  end if;

  if new.event_kind = 'coins_gained'
    and public.bf_community_weekly_coin_prize_event(new.event_key) then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('community-goal:' || event_week::text, 310));
  with inserted as (
    insert into public.bf_community_weekly_goal_runs(
      goal_id, week_start, active, title, description, metric, target, progress,
      reward_kind, reward_key, reward_name, reward_snapshot, configured_by
    )
    select
      s.id, event_week, s.active, s.title, s.description, s.metric, s.target,
      public.bf_community_weekly_goal_progress(s.metric, event_week),
      s.reward_kind, s.reward_key, s.reward_name, s.reward_snapshot, s.configured_by
    from public.bf_community_weekly_goal_settings s
    where s.active
    on conflict (goal_id, week_start) do nothing
    returning goal_id
  )
  select coalesce(array_agg(i.goal_id), '{}'::uuid[])
  into created_goal_ids
  from inserted i;

  update public.bf_community_weekly_goal_runs r
  set progress = r.progress + new.amount
  where r.week_start = event_week
    and r.active
    and r.completed_at is null
    and r.metric = new.event_kind
    and not (r.goal_id = any(created_goal_ids));

  perform public.bf_community_weekly_goal_complete(event_week);
  return new;
end;
$$;

-- Recalculate only active, unfinished coin goals. Completed runs stay frozen.
do $$
declare
  run_week date;
begin
  for run_week in
    select distinct week_start
    from public.bf_community_weekly_goal_runs
    where active
      and completed_at is null
      and metric = 'coins_gained'
  loop
    perform pg_advisory_xact_lock(hashtextextended('community-goal:' || run_week::text, 310));
    update public.bf_community_weekly_goal_runs r
    set progress = public.bf_community_weekly_goal_progress('coins_gained', run_week)
    where r.week_start = run_week
      and r.active
      and r.completed_at is null
      and r.metric = 'coins_gained';
  end loop;
end;
$$;

commit;
