begin;

create table public.bf_community_weekly_goal_settings (
  singleton boolean primary key default true check (singleton),
  active boolean not null default true,
  title text not null check (length(trim(title)) between 1 and 120),
  description text not null default '' check (length(description) <= 500),
  metric text not null check (metric in ('cards_collected', 'coins_gained')),
  target bigint not null check (target between 1 and 1000000000000),
  reward_kind text not null check (reward_kind in ('card', 'variant')),
  reward_key uuid not null,
  reward_name text not null check (length(trim(reward_name)) between 1 and 160),
  reward_snapshot jsonb not null,
  configured_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default clock_timestamp()
);

create table public.bf_community_weekly_goal_runs (
  week_start date primary key,
  active boolean not null,
  title text not null,
  description text not null,
  metric text not null check (metric in ('cards_collected', 'coins_gained')),
  target bigint not null check (target between 1 and 1000000000000),
  progress bigint not null default 0 check (progress >= 0),
  reward_kind text not null check (reward_kind in ('card', 'variant')),
  reward_key uuid not null,
  reward_name text not null,
  reward_snapshot jsonb not null,
  configured_by uuid references auth.users(id) on delete set null,
  completed_at timestamptz,
  inbox_message_id uuid references public.bf_inbox_messages(id) on delete set null,
  recipient_count integer not null default 0 check (recipient_count >= 0),
  created_at timestamptz not null default clock_timestamp()
);

alter table public.bf_community_weekly_goal_settings enable row level security;
alter table public.bf_community_weekly_goal_runs enable row level security;
revoke all on public.bf_community_weekly_goal_settings, public.bf_community_weekly_goal_runs
  from public, anon, authenticated;

create index if not exists bf_quest_events_global_kind_time
  on public.bf_quest_events(event_kind, occurred_at);

create function public.bf_community_weekly_goal_progress(p_metric text, p_week_start date)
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
$$;
revoke all on function public.bf_community_weekly_goal_progress(text, date) from public, anon, authenticated;

create function public.bf_community_weekly_goal_ensure(p_week_start date)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  settings_row public.bf_community_weekly_goal_settings;
  inserted_count integer;
begin
  if p_week_start is null then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('community-goal:' || p_week_start::text, 310));
  if exists (select 1 from public.bf_community_weekly_goal_runs r where r.week_start = p_week_start) then
    return false;
  end if;

  select * into settings_row
  from public.bf_community_weekly_goal_settings
  where singleton and active
  for share;
  if not found then return false; end if;

  insert into public.bf_community_weekly_goal_runs(
    week_start, active, title, description, metric, target, progress,
    reward_kind, reward_key, reward_name, reward_snapshot, configured_by
  ) values (
    p_week_start, settings_row.active, settings_row.title, settings_row.description,
    settings_row.metric, settings_row.target,
    public.bf_community_weekly_goal_progress(settings_row.metric, p_week_start),
    settings_row.reward_kind, settings_row.reward_key, settings_row.reward_name,
    settings_row.reward_snapshot, settings_row.configured_by
  )
  on conflict (week_start) do nothing;
  get diagnostics inserted_count = row_count;
  return inserted_count > 0;
end;
$$;
revoke all on function public.bf_community_weekly_goal_ensure(date) from public, anon, authenticated;

create function public.bf_community_weekly_goal_complete(p_week_start date)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  goal public.bf_community_weekly_goal_runs;
  sender_name_value text;
  message_id_value uuid;
  recipient_count_value integer;
  gift_value jsonb;
  request_value uuid;
  body_value text;
begin
  perform pg_advisory_xact_lock(hashtextextended('community-goal:' || p_week_start::text, 310));
  select * into goal
  from public.bf_community_weekly_goal_runs
  where week_start = p_week_start
  for update;
  if not found or not goal.active or goal.completed_at is not null or goal.progress < goal.target then
    return;
  end if;

  sender_name_value := coalesce(
    (select p.username from public.profiles p where p.id = goal.configured_by),
    'Beast Fusion'
  );
  request_value := md5('bf-community-goal:' || p_week_start::text)::uuid;
  gift_value := jsonb_build_object(
    'kind', goal.reward_kind,
    'key', goal.reward_key::text,
    'name', goal.reward_name,
    'quantity', 1
  );
  if goal.reward_kind = 'card' then
    gift_value := gift_value || jsonb_build_object('template', goal.reward_snapshot);
  end if;
  body_value := 'The community reached ' || goal.target::text || ' ' ||
    case goal.metric when 'cards_collected' then 'cards' else 'coins' end ||
    ' this week. Claim the exclusive ' || goal.reward_name || ' from your Inbox.';

  insert into public.bf_inbox_messages(
    sender_id, sender_name, request_id, audience, target_id, title, body, gifts, request_payload, action_path
  ) values (
    goal.configured_by, sender_name_value, request_value, 'all', null,
    'Weekly community goal complete', body_value, jsonb_build_array(gift_value),
    jsonb_build_object(
      'source', 'community_weekly_goal',
      'week_start', p_week_start,
      'metric', goal.metric,
      'target', goal.target,
      'reward_kind', goal.reward_kind,
      'reward_key', goal.reward_key
    ),
    null
  )
  returning id into message_id_value;

  insert into public.bf_inbox_recipients(user_id, message_id)
  select p.id, message_id_value from public.profiles p
  on conflict (user_id, message_id) do nothing;
  get diagnostics recipient_count_value = row_count;

  update public.bf_community_weekly_goal_runs
  set completed_at = clock_timestamp(),
      inbox_message_id = message_id_value,
      recipient_count = recipient_count_value
  where week_start = p_week_start;
end;
$$;
revoke all on function public.bf_community_weekly_goal_complete(date) from public, anon, authenticated;

create function public.bf_community_weekly_goal_capture_event()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  event_week date := date_trunc('week', new.occurred_at at time zone 'America/New_York')::date;
  created_run boolean;
begin
  if new.event_kind not in ('cards_collected', 'coins_gained') then
    return new;
  end if;

  created_run := public.bf_community_weekly_goal_ensure(event_week);
  if not created_run then
    update public.bf_community_weekly_goal_runs
    set progress = progress + new.amount
    where week_start = event_week
      and active
      and completed_at is null
      and metric = new.event_kind;
  end if;

  perform public.bf_community_weekly_goal_complete(event_week);
  return new;
end;
$$;
revoke all on function public.bf_community_weekly_goal_capture_event() from public, anon, authenticated;
create trigger bf_community_weekly_goal_event_progress
after insert on public.bf_quest_events
for each row execute function public.bf_community_weekly_goal_capture_event();

create function public.bf_community_weekly_goal_state()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  week_value date := date_trunc('week', clock_timestamp() at time zone 'America/New_York')::date;
  goal public.bf_community_weekly_goal_runs;
begin
  if uid is null then raise exception 'Sign in to view the community goal'; end if;
  perform public.bf_community_weekly_goal_ensure(week_value);
  perform public.bf_community_weekly_goal_complete(week_value);
  select * into goal from public.bf_community_weekly_goal_runs where week_start = week_value;
  if not found or not goal.active then return null; end if;

  return jsonb_build_object(
    'week_start', goal.week_start,
    'week_end', goal.week_start + 7,
    'title', goal.title,
    'description', goal.description,
    'metric', goal.metric,
    'target', goal.target,
    'progress', goal.progress,
    'completed', goal.completed_at is not null,
    'reward_kind', goal.reward_kind,
    'reward_name', goal.reward_name,
    'recipient_count', goal.recipient_count,
    'reward_received', exists (
      select 1 from public.bf_inbox_recipients r
      where r.user_id = uid and r.message_id = goal.inbox_message_id
    ),
    'reward_claimed', exists (
      select 1 from public.bf_inbox_recipients r
      where r.user_id = uid and r.message_id = goal.inbox_message_id and r.claimed_at is not null
    )
  );
end;
$$;
revoke all on function public.bf_community_weekly_goal_state() from public, anon;
grant execute on function public.bf_community_weekly_goal_state() to authenticated;

create function public.bf_admin_community_weekly_goal_state()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  week_value date := date_trunc('week', clock_timestamp() at time zone 'America/New_York')::date;
  goal public.bf_community_weekly_goal_runs;
  settings_row public.bf_community_weekly_goal_settings;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  perform public.bf_community_weekly_goal_ensure(week_value);
  perform public.bf_community_weekly_goal_complete(week_value);
  select * into settings_row from public.bf_community_weekly_goal_settings where singleton;
  select * into goal from public.bf_community_weekly_goal_runs where week_start = week_value;

  return jsonb_build_object(
    'settings', case when settings_row.singleton then jsonb_build_object(
      'active', settings_row.active,
      'title', settings_row.title,
      'description', settings_row.description,
      'metric', settings_row.metric,
      'target', settings_row.target,
      'reward_kind', settings_row.reward_kind,
      'reward_key', settings_row.reward_key,
      'reward_name', settings_row.reward_name,
      'updated_at', settings_row.updated_at
    ) else null end,
    'current_week', case when goal.week_start is not null then jsonb_build_object(
      'week_start', goal.week_start,
      'active', goal.active,
      'title', goal.title,
      'description', goal.description,
      'metric', goal.metric,
      'target', goal.target,
      'progress', goal.progress,
      'reward_kind', goal.reward_kind,
      'reward_key', goal.reward_key,
      'reward_name', goal.reward_name,
      'completed_at', goal.completed_at,
      'recipient_count', goal.recipient_count
    ) else null end
  );
end;
$$;
revoke all on function public.bf_admin_community_weekly_goal_state() from public, anon;
grant execute on function public.bf_admin_community_weekly_goal_state() to authenticated;

create function public.bf_admin_community_weekly_goal_save(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  week_value date := date_trunc('week', clock_timestamp() at time zone 'America/New_York')::date;
  active_value boolean;
  title_value text;
  description_value text;
  metric_value text;
  target_value bigint;
  reward_kind_value text;
  reward_key_value uuid;
  reward_name_value text;
  reward_snapshot_value jsonb;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  if jsonb_typeof(p_payload) is distinct from 'object'
    or jsonb_typeof(p_payload->'active') is distinct from 'boolean'
    or jsonb_typeof(p_payload->'target') is distinct from 'number'
    or coalesce(p_payload->>'target', '') !~ '^[0-9]{1,13}$'
    or coalesce(p_payload->>'metric', '') not in ('cards_collected', 'coins_gained')
    or coalesce(p_payload->>'reward_kind', '') not in ('card', 'variant')
    or coalesce(p_payload->>'reward_key', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Choose a weekly goal, target, and exclusive card or variant reward';
  end if;

  active_value := (p_payload->>'active')::boolean;
  title_value := trim(coalesce(p_payload->>'title', ''));
  description_value := trim(coalesce(p_payload->>'description', ''));
  metric_value := p_payload->>'metric';
  target_value := (p_payload->>'target')::bigint;
  reward_kind_value := p_payload->>'reward_kind';
  reward_key_value := (p_payload->>'reward_key')::uuid;
  if title_value = '' or length(title_value) > 120 or length(description_value) > 500
    or target_value < 1 or target_value > 1000000000000 then
    raise exception 'Enter a title, an optional description, and a target between 1 and 1 trillion';
  end if;

  if reward_kind_value = 'card' then
    select to_jsonb(a) into reward_snapshot_value
    from public.bf_active_animal_catalog a
    join public.bf_shared_defaults d on d.identity = 'animal:' || a.id::text and d.exclusive
    where a.id = reward_key_value;
    reward_name_value := reward_snapshot_value->>'name';
  else
    select public.bf_variant_info(v.id) into reward_snapshot_value
    from public.bf_card_variants v
    where v.id = reward_key_value
      and v.active and v.exclusive
      and v.ranked_prize = false
      and v.raid_event_id is null
      and v.room_raid_template_id is null;
    reward_name_value := case
      when coalesce(reward_snapshot_value->>'parent_name', '') = '' then reward_snapshot_value->>'label'
      else (reward_snapshot_value->>'parent_name') || ' · ' || (reward_snapshot_value->>'label')
    end;
  end if;
  if reward_snapshot_value is null or nullif(trim(reward_name_value), '') is null then
    raise exception 'Choose an active exclusive card or variant from the catalog';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('community-goal:' || week_value::text, 310));
  insert into public.bf_community_weekly_goal_settings(
    singleton, active, title, description, metric, target,
    reward_kind, reward_key, reward_name, reward_snapshot, configured_by, updated_at
  ) values (
    true, active_value, title_value, description_value, metric_value, target_value,
    reward_kind_value, reward_key_value, reward_name_value, reward_snapshot_value, uid, clock_timestamp()
  )
  on conflict (singleton) do update set
    active = excluded.active,
    title = excluded.title,
    description = excluded.description,
    metric = excluded.metric,
    target = excluded.target,
    reward_kind = excluded.reward_kind,
    reward_key = excluded.reward_key,
    reward_name = excluded.reward_name,
    reward_snapshot = excluded.reward_snapshot,
    configured_by = excluded.configured_by,
    updated_at = excluded.updated_at;

  insert into public.bf_community_weekly_goal_runs(
    week_start, active, title, description, metric, target, progress,
    reward_kind, reward_key, reward_name, reward_snapshot, configured_by
  ) values (
    week_value, active_value, title_value, description_value, metric_value, target_value,
    public.bf_community_weekly_goal_progress(metric_value, week_value),
    reward_kind_value, reward_key_value, reward_name_value, reward_snapshot_value, uid
  )
  on conflict (week_start) do update set
    active = excluded.active,
    title = excluded.title,
    description = excluded.description,
    metric = excluded.metric,
    target = excluded.target,
    progress = public.bf_community_weekly_goal_progress(excluded.metric, week_value),
    reward_kind = excluded.reward_kind,
    reward_key = excluded.reward_key,
    reward_name = excluded.reward_name,
    reward_snapshot = excluded.reward_snapshot,
    configured_by = excluded.configured_by
  where public.bf_community_weekly_goal_runs.completed_at is null;

  perform public.bf_community_weekly_goal_complete(week_value);
  return public.bf_admin_community_weekly_goal_state();
end;
$$;
revoke all on function public.bf_admin_community_weekly_goal_save(jsonb) from public, anon;
grant execute on function public.bf_admin_community_weekly_goal_save(jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
