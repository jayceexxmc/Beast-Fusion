begin;

alter table public.bf_bible_progress
  add column if not exists hub_visit_streak integer not null default 0 check (hub_visit_streak >= 0),
  add column if not exists hub_visit_best_streak integer not null default 0 check (hub_visit_best_streak >= 0),
  add column if not exists hub_visit_last_date date;

create or replace function public.bf_bible_hub_visit(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
set "TimeZone" to 'America/New_York'
as $function$
declare
  s public.bf_bible_progress;
  today date := (clock_timestamp() at time zone 'America/New_York')::date;
  current_streak integer;
  best_streak integer;
begin
  if p_user is null then
    raise exception 'Sign in to open the Bible Hub';
  end if;

  insert into public.bf_bible_progress(user_id)
  values (p_user)
  on conflict (user_id) do nothing;

  select * into s
  from public.bf_bible_progress
  where user_id = p_user
  for update;

  if s.hub_visit_last_date is distinct from today then
    current_streak := case
      when s.hub_visit_last_date = today - 1 then s.hub_visit_streak + 1
      else 1
    end;
    best_streak := greatest(s.hub_visit_best_streak, current_streak);

    update public.bf_bible_progress
    set hub_visit_streak = current_streak,
        hub_visit_best_streak = best_streak,
        hub_visit_last_date = today
    where user_id = p_user;
  else
    current_streak := s.hub_visit_streak;
    best_streak := s.hub_visit_best_streak;
  end if;

  return jsonb_build_object(
    'date', today,
    'timezone', 'America/New_York',
    'current_streak', current_streak,
    'best_streak', best_streak,
    'visited_today', true
  );
end
$function$;

revoke all on function public.bf_bible_hub_visit(uuid) from public, anon, authenticated;
grant execute on function public.bf_bible_hub_visit(uuid) to service_role;

notify pgrst, 'reload schema';
commit;
