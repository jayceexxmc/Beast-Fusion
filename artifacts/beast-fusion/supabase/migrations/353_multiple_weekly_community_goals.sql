begin;
set local lock_timeout = '5s';

alter table public.bf_community_weekly_goal_settings
  add column id uuid not null default gen_random_uuid();
alter table public.bf_community_weekly_goal_settings
  drop constraint bf_community_weekly_goal_settings_pkey;
alter table public.bf_community_weekly_goal_settings
  add constraint bf_community_weekly_goal_settings_pkey primary key (id);

alter table public.bf_community_weekly_goal_runs
  add column goal_id uuid;
update public.bf_community_weekly_goal_runs r
set goal_id = (select s.id from public.bf_community_weekly_goal_settings s limit 1)
where r.goal_id is null;
alter table public.bf_community_weekly_goal_runs
  alter column goal_id set not null;
alter table public.bf_community_weekly_goal_runs
  drop constraint bf_community_weekly_goal_runs_pkey;
alter table public.bf_community_weekly_goal_runs
  add constraint bf_community_weekly_goal_runs_pkey primary key (goal_id, week_start);
alter table public.bf_community_weekly_goal_runs
  add constraint bf_community_weekly_goal_runs_goal_id_fkey
  foreign key (goal_id) references public.bf_community_weekly_goal_settings(id) on delete restrict;
create index if not exists bf_community_weekly_goal_runs_week_status
  on public.bf_community_weekly_goal_runs(week_start, active, completed_at);

create or replace function public.bf_community_weekly_goal_ensure(p_week_start date)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  inserted_count integer;
begin
  if p_week_start is null then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('community-goal:' || p_week_start::text, 310));

  insert into public.bf_community_weekly_goal_runs(
    goal_id, week_start, active, title, description, metric, target, progress,
    reward_kind, reward_key, reward_name, reward_snapshot, configured_by
  )
  select
    s.id, p_week_start, s.active, s.title, s.description, s.metric, s.target,
    public.bf_community_weekly_goal_progress(s.metric, p_week_start),
    s.reward_kind, s.reward_key, s.reward_name, s.reward_snapshot, s.configured_by
  from public.bf_community_weekly_goal_settings s
  where s.active
  on conflict (goal_id, week_start) do nothing;
  get diagnostics inserted_count = row_count;
  return inserted_count > 0;
end;
$$;

create or replace function public.bf_community_weekly_goal_complete(p_week_start date)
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
  if p_week_start is null then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('community-goal:' || p_week_start::text, 310));

  for goal in
    select * from public.bf_community_weekly_goal_runs r
    where r.week_start = p_week_start
      and r.active
      and r.completed_at is null
      and r.progress >= r.target
    order by r.goal_id
    for update
  loop
    sender_name_value := coalesce(
      (select p.username from public.profiles p where p.id = goal.configured_by),
      'Beast Fusion'
    );
    request_value := md5('bf-community-goal:' || p_week_start::text || ':' || goal.goal_id::text)::uuid;
    gift_value := jsonb_build_object(
      'kind', goal.reward_kind,
      'key', goal.reward_key::text,
      'name', goal.reward_name,
      'quantity', 1
    );
    if goal.reward_kind = 'card' then
      gift_value := gift_value || jsonb_build_object('template', goal.reward_snapshot);
    end if;

    body_value := case goal.metric
      when 'cards_collected' then 'The community collected ' || goal.target::text || ' card copies this week.'
      when 'coins_gained' then 'The community earned ' || goal.target::text || ' coins this week.'
      when 'coins_spent' then 'The community spent ' || goal.target::text || ' coins this week.'
      when 'minigames_played' then 'The community played ' || goal.target::text || ' minigames this week.'
      when 'battles_played' then 'The community played ' || goal.target::text || ' battles this week.'
      when 'fusions_created' then 'The community made ' || goal.target::text || ' fusions this week.'
      when 'crates_opened' then 'The community opened ' || goal.target::text || ' crates this week.'
      else 'The community reached its weekly goal.'
    end || ' Claim the exclusive ' || goal.reward_name || ' from your Inbox.';

    insert into public.bf_inbox_messages(
      sender_id, sender_name, request_id, audience, target_id, title, body, gifts, request_payload, action_path
    ) values (
      goal.configured_by, sender_name_value, request_value, 'all', null,
      'Weekly community goal complete', body_value, jsonb_build_array(gift_value),
      jsonb_build_object(
        'source', 'community_weekly_goal',
        'goal_id', goal.goal_id,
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
    where goal_id = goal.goal_id and week_start = p_week_start;
  end loop;
end;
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

create or replace function public.bf_admin_community_weekly_goal_state()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  week_value date := date_trunc('week', clock_timestamp() at time zone 'America/New_York')::date;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  perform public.bf_community_weekly_goal_ensure(week_value);
  perform public.bf_community_weekly_goal_complete(week_value);

  return jsonb_build_object(
    'settings', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id',s.id,'active',s.active,'title',s.title,'description',s.description,
        'metric',s.metric,'target',s.target,'reward_kind',s.reward_kind,
        'reward_key',s.reward_key,'reward_name',s.reward_name,'updated_at',s.updated_at
      ) order by s.active desc,s.updated_at desc,s.id), '[]'::jsonb)
      from public.bf_community_weekly_goal_settings s
    ),
    'current_week', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'goal_id',r.goal_id,'week_start',r.week_start,'active',r.active,
        'title',r.title,'description',r.description,'metric',r.metric,'target',r.target,
        'progress',r.progress,'reward_kind',r.reward_kind,'reward_key',r.reward_key,
        'reward_name',r.reward_name,'completed_at',r.completed_at,
        'recipient_count',r.recipient_count
      ) order by r.created_at,r.goal_id), '[]'::jsonb)
      from public.bf_community_weekly_goal_runs r
      where r.week_start=week_value
    )
  );
end;
$$;

create or replace function public.bf_admin_community_weekly_goal_save(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  week_value date := date_trunc('week', clock_timestamp() at time zone 'America/New_York')::date;
  setting_id uuid;
  setting_row public.bf_community_weekly_goal_settings;
  active_value boolean;
  title_value text;
  description_value text;
  metric_value text;
  target_value bigint;
  reward_kind_value text;
  reward_key_value uuid;
  reward_name_value text;
  reward_snapshot_value jsonb;
  response_value jsonb;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  if jsonb_typeof(p_payload) is distinct from 'object'
    or jsonb_typeof(p_payload->'active') is distinct from 'boolean'
    or jsonb_typeof(p_payload->'target') is distinct from 'number'
    or coalesce(p_payload->>'target', '') !~ '^[0-9]{1,13}$'
    or (nullif(p_payload->>'id','') is not null
      and coalesce(p_payload->>'id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    or coalesce(p_payload->>'metric', '') not in (
      'cards_collected','coins_gained','coins_spent','minigames_played',
      'battles_played','fusions_created','crates_opened'
    )
    or coalesce(p_payload->>'reward_kind', '') not in ('card','variant','trophy')
    or coalesce(p_payload->>'reward_key', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  then
    raise exception 'Choose a weekly goal, target, and reward';
  end if;

  setting_id := nullif(p_payload->>'id','')::uuid;
  active_value := (p_payload->>'active')::boolean;
  title_value := trim(coalesce(p_payload->>'title',''));
  description_value := trim(coalesce(p_payload->>'description',''));
  metric_value := p_payload->>'metric';
  target_value := (p_payload->>'target')::bigint;
  reward_kind_value := p_payload->>'reward_kind';
  reward_key_value := (p_payload->>'reward_key')::uuid;
  if title_value = '' or length(title_value) > 120 or length(description_value) > 500
    or target_value < 1 or target_value > 1000000000000
  then
    raise exception 'Enter a title, an optional description, and a target between 1 and 1 trillion';
  end if;

  if reward_kind_value = 'card' then
    select to_jsonb(a) into reward_snapshot_value
    from public.bf_active_animal_catalog a
    join public.bf_shared_defaults d on d.identity = 'animal:' || a.id::text and d.exclusive
    where a.id = reward_key_value;
    reward_name_value := reward_snapshot_value->>'name';
  elsif reward_kind_value = 'variant' then
    select public.bf_variant_info(v.id) into reward_snapshot_value
    from public.bf_card_variants v
    where v.id = reward_key_value
      and v.active and v.exclusive
      and v.ranked_prize = false
      and v.raid_event_id is null
      and v.room_raid_template_id is null;
    reward_name_value := case
      when coalesce(reward_snapshot_value->>'parent_name','') = '' then reward_snapshot_value->>'label'
      else (reward_snapshot_value->>'parent_name') || ' · ' || (reward_snapshot_value->>'label')
    end;
  else
    select to_jsonb(t) into reward_snapshot_value
    from public.bf_trophy_catalog t
    where t.id=reward_key_value and t.active and t.is_public;
    reward_name_value := reward_snapshot_value->>'name';
  end if;
  if reward_snapshot_value is null or nullif(trim(reward_name_value),'') is null then
    raise exception 'Choose an active reward from the catalog';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('community-goal:' || week_value::text, 310));
  if setting_id is null then
    insert into public.bf_community_weekly_goal_settings(
      singleton,active,title,description,metric,target,reward_kind,reward_key,
      reward_name,reward_snapshot,configured_by,updated_at
    ) values (
      true,active_value,title_value,description_value,metric_value,target_value,
      reward_kind_value,reward_key_value,reward_name_value,reward_snapshot_value,uid,clock_timestamp()
    ) returning * into setting_row;
  else
    update public.bf_community_weekly_goal_settings
    set active=active_value,title=title_value,description=description_value,
        metric=metric_value,target=target_value,reward_kind=reward_kind_value,
        reward_key=reward_key_value,reward_name=reward_name_value,
        reward_snapshot=reward_snapshot_value,configured_by=uid,updated_at=clock_timestamp()
    where id=setting_id
    returning * into setting_row;
    if setting_row.id is null then raise exception 'Weekly goal not found'; end if;
  end if;

  insert into public.bf_community_weekly_goal_runs(
    goal_id,week_start,active,title,description,metric,target,progress,
    reward_kind,reward_key,reward_name,reward_snapshot,configured_by
  ) values (
    setting_row.id,week_value,setting_row.active,setting_row.title,setting_row.description,
    setting_row.metric,setting_row.target,
    public.bf_community_weekly_goal_progress(setting_row.metric,week_value),
    setting_row.reward_kind,setting_row.reward_key,setting_row.reward_name,
    setting_row.reward_snapshot,setting_row.configured_by
  )
  on conflict (goal_id,week_start) do update set
    active=excluded.active,
    title=excluded.title,
    description=excluded.description,
    metric=excluded.metric,
    target=excluded.target,
    progress=public.bf_community_weekly_goal_progress(excluded.metric,week_value),
    reward_kind=excluded.reward_kind,
    reward_key=excluded.reward_key,
    reward_name=excluded.reward_name,
    reward_snapshot=excluded.reward_snapshot,
    configured_by=excluded.configured_by
  where public.bf_community_weekly_goal_runs.completed_at is null;

  perform public.bf_community_weekly_goal_ensure(week_value);
  perform public.bf_community_weekly_goal_complete(week_value);
  response_value := public.bf_admin_community_weekly_goal_state();
  return response_value || jsonb_build_object('saved_setting_id',setting_row.id);
end;
$$;

create or replace function public.bf_community_weekly_goal_state()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  week_value date := date_trunc('week', clock_timestamp() at time zone 'America/New_York')::date;
  goal public.bf_community_weekly_goal_runs;
  reward_preview jsonb;
  preview_stats jsonb;
  parent_art text;
  goals_value jsonb := '[]'::jsonb;
begin
  if uid is null then raise exception 'Sign in to view community goals'; end if;
  perform public.bf_community_weekly_goal_ensure(week_value);
  perform public.bf_community_weekly_goal_complete(week_value);

  for goal in
    select * from public.bf_community_weekly_goal_runs r
    where r.week_start=week_value and r.active
    order by r.created_at,r.goal_id
  loop
    reward_preview := null;
    preview_stats := null;
    parent_art := null;
    if goal.reward_kind = 'card' then
      select s.image_path into parent_art
      from public.bf_shared_defaults s
      where s.identity='animal:' || goal.reward_key::text;
      reward_preview := jsonb_build_object(
        'id',goal.reward_snapshot->>'id',
        'name',goal.reward_snapshot->>'name',
        'element',goal.reward_snapshot->>'element',
        'secondary_element',goal.reward_snapshot->'secondary_element',
        'tertiary_element',goal.reward_snapshot->'tertiary_element',
        'power',coalesce(nullif(goal.reward_snapshot->>'power','')::integer,0),
        'rarity',coalesce(goal.reward_snapshot->>'rarity','common'),
        'category','Animal',
        'species',goal.reward_snapshot->>'species',
        'scientific_name',goal.reward_snapshot->>'scientific_name',
        'art_seed',nullif(goal.reward_snapshot->>'art_seed','')::integer,
        'image_path',null,
        'shared_image_path',parent_art,
        'crop_x',50,
        'crop_y',50
      );
    elsif goal.reward_kind = 'variant' then
      preview_stats := coalesce(
        nullif(goal.reward_snapshot->'effective_stats','null'::jsonb),
        nullif(goal.reward_snapshot->'standalone_stats','null'::jsonb),
        '{}'::jsonb
      );
      select s.image_path into parent_art
      from public.bf_shared_defaults s
      where s.identity=goal.reward_snapshot->>'parent_identity';
      reward_preview := jsonb_build_object(
        'id',goal.reward_snapshot->>'id',
        'name',coalesce(
          nullif(goal.reward_snapshot->>'parent_name','') || ' · ' || nullif(goal.reward_snapshot->>'label',''),
          goal.reward_snapshot->>'label'
        ),
        'element',coalesce(preview_stats->>'element','Earth'),
        'secondary_element',preview_stats->'secondary_element',
        'tertiary_element',preview_stats->'tertiary_element',
        'power',coalesce(nullif(preview_stats->>'power','')::integer,0),
        'rarity',coalesce(preview_stats->>'rarity','common'),
        'category',case
          when coalesce(goal.reward_snapshot->>'parent_identity','') like 'fusion:%' then 'Fusion'
          else coalesce(preview_stats->>'category','Animal')
        end,
        'species',coalesce(goal.reward_snapshot->>'parent_name',goal.reward_snapshot->>'label'),
        'image_path',null,
        'shared_image_path',coalesce(nullif(goal.reward_snapshot->>'image_path',''),parent_art),
        'variant_id',goal.reward_snapshot->>'id',
        'standalone_variant_id',goal.reward_snapshot->>'id',
        'variant_label',goal.reward_snapshot->>'label',
        'crop_x',50,
        'crop_y',50
      );
    else
      reward_preview := jsonb_build_object(
        'kind','trophy',
        'id',goal.reward_snapshot->>'id',
        'name',goal.reward_name,
        'category','Trophy',
        'image_path',goal.reward_snapshot->>'image_path'
      );
    end if;

    goals_value := goals_value || jsonb_build_array(jsonb_build_object(
      'goal_id',goal.goal_id,
      'week_start',goal.week_start,
      'week_end',goal.week_start+7,
      'title',goal.title,
      'description',goal.description,
      'metric',goal.metric,
      'target',goal.target,
      'progress',goal.progress,
      'completed',goal.completed_at is not null,
      'reward_kind',goal.reward_kind,
      'reward_name',goal.reward_name,
      'reward_preview',reward_preview,
      'recipient_count',goal.recipient_count,
      'reward_received',exists(
        select 1 from public.bf_inbox_recipients r
        where r.user_id=uid and r.message_id=goal.inbox_message_id
      ),
      'reward_claimed',exists(
        select 1 from public.bf_inbox_recipients r
        where r.user_id=uid and r.message_id=goal.inbox_message_id and r.claimed_at is not null
      )
    ));
  end loop;

  return goals_value;
end;
$$;

revoke all on function public.bf_community_weekly_goal_ensure(date) from public,anon,authenticated;
revoke all on function public.bf_community_weekly_goal_complete(date) from public,anon,authenticated;
revoke all on function public.bf_community_weekly_goal_capture_event() from public,anon,authenticated;
revoke all on function public.bf_admin_community_weekly_goal_state() from public,anon;
grant execute on function public.bf_admin_community_weekly_goal_state() to authenticated;
revoke all on function public.bf_admin_community_weekly_goal_save(jsonb) from public,anon;
grant execute on function public.bf_admin_community_weekly_goal_save(jsonb) to authenticated;
revoke all on function public.bf_community_weekly_goal_state() from public,anon;
grant execute on function public.bf_community_weekly_goal_state() to authenticated;

notify pgrst, 'reload schema';
commit;
