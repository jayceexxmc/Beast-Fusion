begin;

alter table public.bf_community_weekly_goal_settings
  add column if not exists start_date date not null
  default date_trunc('week',clock_timestamp() at time zone 'America/New_York')::date;

do $add_start_date_constraint$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.bf_community_weekly_goal_settings'::regclass
      and conname='bf_community_weekly_goal_settings_start_monday'
  ) then
    alter table public.bf_community_weekly_goal_settings
      add constraint bf_community_weekly_goal_settings_start_monday
      check (extract(isodow from start_date)=1);
  end if;
end
$add_start_date_constraint$;

do $patch_goal_ensure$
declare
  definition text;
  old_filter text;
  new_filter text;
begin
  select pg_get_functiondef('public.bf_community_weekly_goal_ensure(date)'::regprocedure)
    into definition;
  old_filter:=$old_filter$  where s.active
  on conflict (goal_id, week_start) do nothing;$old_filter$;
  new_filter:=$new_filter$  where s.active and s.start_date<=p_week_start
  on conflict (goal_id, week_start) do nothing;$new_filter$;
  if position(old_filter in definition)=0 then
    raise exception 'Expected community-goal start filter was not found';
  end if;
  execute replace(definition,old_filter,new_filter);
end
$patch_goal_ensure$;

do $patch_goal_capture$
declare
  definition text;
  old_insert_filter text;
  new_insert_filter text;
  old_update_filter text;
  new_update_filter text;
begin
  select pg_get_functiondef('public.bf_community_weekly_goal_capture_event()'::regprocedure)
    into definition;
  old_insert_filter:=$old_insert_filter$    where s.active
    on conflict (goal_id, week_start) do nothing$old_insert_filter$;
  new_insert_filter:=$new_insert_filter$    where s.active and s.start_date<=event_week
    on conflict (goal_id, week_start) do nothing$new_insert_filter$;
  if position(old_insert_filter in definition)=0 then
    raise exception 'Expected community-goal event creation filter was not found';
  end if;
  definition:=replace(definition,old_insert_filter,new_insert_filter);

  old_update_filter:=$old_update_filter$    and not (r.goal_id = any(created_goal_ids));$old_update_filter$;
  new_update_filter:=$new_update_filter$    and not (r.goal_id = any(created_goal_ids))
    and exists (
      select 1 from public.bf_community_weekly_goal_settings s
      where s.id=r.goal_id and s.deleted_at is null and s.active and s.start_date<=event_week
    );$new_update_filter$;
  if position(old_update_filter in definition)=0 then
    raise exception 'Expected community-goal event update filter was not found';
  end if;
  execute replace(definition,old_update_filter,new_update_filter);
end
$patch_goal_capture$;

do $patch_player_state$
declare
  definition text;
  old_filter text;
  new_filter text;
begin
  select pg_get_functiondef('public.bf_community_weekly_goal_state()'::regprocedure)
    into definition;
  old_filter:=$old_filter$where r.week_start=week_value and r.active$old_filter$;
  new_filter:=$new_filter$where r.week_start=week_value and r.active and s.start_date<=week_value$new_filter$;
  if position(old_filter in definition)=0 then
    raise exception 'Expected player community-goal start filter was not found';
  end if;
  execute replace(definition,old_filter,new_filter);
end
$patch_player_state$;

do $patch_admin_state$
declare
  definition text;
  old_setting_fields text;
  new_setting_fields text;
  old_week_filter text;
  new_week_filter text;
begin
  select pg_get_functiondef('public.bf_admin_community_weekly_goal_state()'::regprocedure)
    into definition;
  old_setting_fields:=$old_setting_fields$'id',s.id,'active',s.active,'title',s.title,'description',s.description,$old_setting_fields$;
  new_setting_fields:=$new_setting_fields$'id',s.id,'active',s.active,'start_date',s.start_date,
        'title',s.title,'description',s.description,$new_setting_fields$;
  if position(old_setting_fields in definition)=0 then
    raise exception 'Expected admin community-goal settings fields were not found';
  end if;
  definition:=replace(definition,old_setting_fields,new_setting_fields);

  old_week_filter:=$old_week_filter$where r.week_start=week_value and exists (select 1 from public.bf_community_weekly_goal_settings s where s.id=r.goal_id and s.deleted_at is null)$old_week_filter$;
  new_week_filter:=$new_week_filter$where r.week_start=week_value and exists (
        select 1 from public.bf_community_weekly_goal_settings s
        where s.id=r.goal_id and s.deleted_at is null and s.start_date<=week_value
      )$new_week_filter$;
  if position(old_week_filter in definition)=0 then
    raise exception 'Expected admin current-week schedule filter was not found';
  end if;
  execute replace(definition,old_week_filter,new_week_filter);
end
$patch_admin_state$;

do $patch_admin_save$
declare
  definition text;
  old_target_declaration text;
  new_target_declaration text;
  old_payload_validation text;
  new_payload_validation text;
  old_assignments text;
  new_assignments text;
  old_insert_columns text;
  new_insert_columns text;
  old_update_fields text;
  new_update_fields text;
  old_run_start text;
  new_run_start text;
  old_run_end text;
  new_run_end text;
begin
  select pg_get_functiondef('public.bf_admin_community_weekly_goal_save(jsonb)'::regprocedure)
    into definition;

  old_target_declaration:=$old_target_declaration$  target_value bigint;
  reward_kind_value text;$old_target_declaration$;
  new_target_declaration:=$new_target_declaration$  target_value bigint;
  start_date_value date;
  reward_kind_value text;$new_target_declaration$;
  if position(old_target_declaration in definition)=0 then
    raise exception 'Expected admin community-goal date variable anchor was not found';
  end if;
  definition:=replace(definition,old_target_declaration,new_target_declaration);

  old_payload_validation:=$old_payload_validation$    or jsonb_typeof(p_payload->'target') is distinct from 'number'
    or coalesce(p_payload->>'target', '') !~ '^[0-9]{1,13}$'$old_payload_validation$;
  new_payload_validation:=$new_payload_validation$    or jsonb_typeof(p_payload->'target') is distinct from 'number'
    or coalesce(p_payload->>'target', '') !~ '^[0-9]{1,13}$'
    or jsonb_typeof(p_payload->'start_date') is distinct from 'string'
    or coalesce(p_payload->>'start_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'$new_payload_validation$;
  if position(old_payload_validation in definition)=0 then
    raise exception 'Expected admin community-goal date validation anchor was not found';
  end if;
  definition:=replace(definition,old_payload_validation,new_payload_validation);

  old_assignments:=$old_assignments$  target_value := (p_payload->>'target')::bigint;
  reward_kind_value := p_payload->>'reward_kind';$old_assignments$;
  new_assignments:=$new_assignments$  target_value := (p_payload->>'target')::bigint;
  start_date_value := (p_payload->>'start_date')::date;
  if extract(isodow from start_date_value)<>1 then
    raise exception 'Choose a Monday for the first week of a community goal';
  end if;
  reward_kind_value := p_payload->>'reward_kind';$new_assignments$;
  if position(old_assignments in definition)=0 then
    raise exception 'Expected admin community-goal date assignment anchor was not found';
  end if;
  definition:=replace(definition,old_assignments,new_assignments);

  old_insert_columns:=$old_insert_columns$      singleton,active,title,description,metric,target,reward_kind,reward_key,
      reward_name,reward_snapshot,configured_by,updated_at
    ) values (
      true,active_value,title_value,description_value,metric_value,target_value,
      reward_kind_value,reward_key_value,reward_name_value,reward_snapshot_value,uid,clock_timestamp()$old_insert_columns$;
  new_insert_columns:=$new_insert_columns$      singleton,active,start_date,title,description,metric,target,reward_kind,reward_key,
      reward_name,reward_snapshot,configured_by,updated_at
    ) values (
      true,active_value,start_date_value,title_value,description_value,metric_value,target_value,
      reward_kind_value,reward_key_value,reward_name_value,reward_snapshot_value,uid,clock_timestamp()$new_insert_columns$;
  if position(old_insert_columns in definition)=0 then
    raise exception 'Expected admin community-goal insert fields were not found';
  end if;
  definition:=replace(definition,old_insert_columns,new_insert_columns);

  old_update_fields:=$old_update_fields$    set active=active_value,title=title_value,description=description_value,
        metric=metric_value,target=target_value,reward_kind=reward_kind_value,$old_update_fields$;
  new_update_fields:=$new_update_fields$    set active=active_value,start_date=start_date_value,title=title_value,description=description_value,
        metric=metric_value,target=target_value,reward_kind=reward_kind_value,$new_update_fields$;
  if position(old_update_fields in definition)=0 then
    raise exception 'Expected admin community-goal update fields were not found';
  end if;
  definition:=replace(definition,old_update_fields,new_update_fields);

  old_run_start:=$old_run_start$  insert into public.bf_community_weekly_goal_runs($old_run_start$;
  new_run_start:=$new_run_start$  if week_value < setting_row.start_date then
    update public.bf_community_weekly_goal_runs
    set active=false
    where goal_id=setting_row.id and week_start=week_value and completed_at is null;
  else
    insert into public.bf_community_weekly_goal_runs($new_run_start$;
  if position(old_run_start in definition)=0 then
    raise exception 'Expected admin community-goal run creation was not found';
  end if;
  definition:=replace(definition,old_run_start,new_run_start);

  old_run_end:=$old_run_end$  where public.bf_community_weekly_goal_runs.completed_at is null;

  perform public.bf_community_weekly_goal_ensure(week_value);$old_run_end$;
  new_run_end:=$new_run_end$  where public.bf_community_weekly_goal_runs.completed_at is null;
  end if;

  perform public.bf_community_weekly_goal_ensure(week_value);$new_run_end$;
  if position(old_run_end in definition)=0 then
    raise exception 'Expected admin community-goal run update terminator was not found';
  end if;
  execute replace(definition,old_run_end,new_run_end);
end
$patch_admin_save$;

do $assert_schedule_fields$
declare
  ensure_definition text;
  event_definition text;
  save_definition text;
  admin_state_definition text;
begin
  select pg_get_functiondef('public.bf_community_weekly_goal_ensure(date)'::regprocedure) into ensure_definition;
  select pg_get_functiondef('public.bf_community_weekly_goal_capture_event()'::regprocedure) into event_definition;
  select pg_get_functiondef('public.bf_admin_community_weekly_goal_save(jsonb)'::regprocedure) into save_definition;
  select pg_get_functiondef('public.bf_admin_community_weekly_goal_state()'::regprocedure) into admin_state_definition;
  if position('s.start_date<=p_week_start' in ensure_definition)=0
    or position('s.start_date<=event_week' in event_definition)=0
    or position('start_date_value' in save_definition)=0
    or position('''start_date'',s.start_date' in admin_state_definition)=0 then
    raise exception 'Weekly community-goal schedule was not applied to every required path';
  end if;
end
$assert_schedule_fields$;

commit;
