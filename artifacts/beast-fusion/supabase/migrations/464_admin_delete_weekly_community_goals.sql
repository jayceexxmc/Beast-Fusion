begin;
set local lock_timeout = '5s';

alter table public.bf_community_weekly_goal_settings
  add column if not exists deleted_at timestamptz;

do $patch$
declare
  body text;
  old_text text;
  new_text text;
begin
  body := pg_get_functiondef('public.bf_admin_community_weekly_goal_state()'::regprocedure);

  old_text := 'from public.bf_community_weekly_goal_settings s';
  new_text := old_text || ' where s.deleted_at is null';
  if position(new_text in body) = 0 then
    if position(old_text in body) = 0 then raise exception 'Admin goal settings query changed'; end if;
    body := replace(body, old_text, new_text);
  end if;

  old_text := 'where r.week_start=week_value';
  new_text := old_text || ' and exists (select 1 from public.bf_community_weekly_goal_settings s where s.id=r.goal_id and s.deleted_at is null)';
  if position(new_text in body) = 0 then
    if position(old_text in body) = 0 then raise exception 'Admin goal run query changed'; end if;
    body := replace(body, old_text, new_text);
  end if;
  execute body;

  body := pg_get_functiondef('public.bf_community_weekly_goal_state()'::regprocedure);
  old_text := $old$select * from public.bf_community_weekly_goal_runs r
    where r.week_start=week_value and r.active$old$;
  new_text := $new$select r.* from public.bf_community_weekly_goal_runs r
    join public.bf_community_weekly_goal_settings s on s.id=r.goal_id and s.deleted_at is null
    where r.week_start=week_value and r.active$new$;
  if position(new_text in body) = 0 then
    if position(old_text in body) = 0 then raise exception 'Public goal run query changed'; end if;
    body := replace(body, old_text, new_text);
  end if;
  execute body;

  body := pg_get_functiondef('public.bf_admin_community_weekly_goal_save(jsonb)'::regprocedure);
  old_text := $old$where id=setting_id
    returning * into setting_row;$old$;
  new_text := $new$where id=setting_id and deleted_at is null
    returning * into setting_row;$new$;
  if position(new_text in body) = 0 then
    if position(old_text in body) = 0 then raise exception 'Admin goal update query changed'; end if;
    body := replace(body, old_text, new_text);
  end if;
  execute body;
end;
$patch$;

create or replace function public.bf_admin_community_weekly_goal_delete(p_goal_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  week_value date := date_trunc('week', clock_timestamp() at time zone 'America/New_York')::date;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  if p_goal_id is null then raise exception 'Choose a weekly goal to delete'; end if;

  perform pg_advisory_xact_lock(hashtextextended('community-goal:' || week_value::text, 310));
  update public.bf_community_weekly_goal_settings
  set active=false, deleted_at=clock_timestamp(), updated_at=clock_timestamp()
  where id=p_goal_id and deleted_at is null;
  if not found then raise exception 'Weekly goal not found'; end if;

  update public.bf_community_weekly_goal_runs
  set active=false
  where goal_id=p_goal_id and completed_at is null and active;

  return public.bf_admin_community_weekly_goal_state();
end;
$$;

revoke all on function public.bf_admin_community_weekly_goal_delete(uuid) from public, anon;
grant execute on function public.bf_admin_community_weekly_goal_delete(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
