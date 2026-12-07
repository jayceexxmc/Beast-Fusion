begin;

create table if not exists public.bf_trophy_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  spotlight_enabled boolean not null default true,
  updated_at timestamptz not null default clock_timestamp()
);

alter table public.bf_trophy_preferences enable row level security;
revoke all on public.bf_trophy_preferences from public, anon, authenticated;

create or replace function public.bf_trophy_set_spotlight_enabled(p_enabled boolean)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in to change Trophy Machine spotlight odds'; end if;
  if p_enabled is null then raise exception 'Choose whether the spotlight is on or off'; end if;
  perform pg_advisory_xact_lock(hashtextextended('trophy-buy:' || uid::text, 0));

  insert into public.bf_trophy_preferences(user_id,spotlight_enabled)
    values(uid,p_enabled)
    on conflict(user_id) do update
      set spotlight_enabled=excluded.spotlight_enabled,updated_at=clock_timestamp();

  return jsonb_build_object('spotlight_enabled',p_enabled);
end;
$$;

do $migration$
declare
  definition text;
  state_anchor text := $anchor$'spotlight', spotlight_info$anchor$;
  state_replacement text := $replacement$'spotlight_enabled', coalesce((select p.spotlight_enabled from public.bf_trophy_preferences p where p.user_id=uid), true),
    'spotlight', spotlight_info$replacement$;
  buy_declare_anchor text := 'spotlight_id uuid;';
  buy_declare_replacement text := 'spotlight_id uuid;' || chr(10) || '   spotlight_enabled boolean := true;';
  buy_logic_anchor text := 'spotlight_info := public.bf_trophy_ensure_daily_spotlight();';
  buy_logic_replacement text := $replacement$select coalesce((select p.spotlight_enabled
    from public.bf_trophy_preferences p where p.user_id=uid), true)
    into spotlight_enabled;

  spotlight_info := public.bf_trophy_ensure_daily_spotlight();$replacement$;
  buy_condition_anchor text := $anchor$if spotlight_info->>'status' = 'available' then$anchor$;
  buy_condition_replacement text := $replacement$if spotlight_enabled and spotlight_info->>'status' = 'available' then$replacement$;
begin
  definition := pg_get_functiondef('public.bf_trophy_state()'::regprocedure);
  if position(state_replacement in definition)=0 then
    if position(state_anchor in definition)=0 then raise exception 'Could not locate the Trophy Machine state response'; end if;
    definition := replace(definition,state_anchor,state_replacement);
  end if;
  if position(state_replacement in definition)=0 then raise exception 'Trophy Machine state preference could not be added'; end if;
  execute definition;

  definition := pg_get_functiondef('public.bf_trophy_buy(uuid)'::regprocedure);
  if position(buy_declare_replacement in definition)=0 then
    if position(buy_declare_anchor in definition)=0 then raise exception 'Could not locate the Trophy Machine roll declarations'; end if;
    definition := replace(definition,buy_declare_anchor,buy_declare_replacement);
  end if;
  if position(buy_declare_replacement in definition)=0 then raise exception 'Trophy Machine preference variable could not be added'; end if;

  if position(buy_logic_replacement in definition)=0 then
    if position(buy_logic_anchor in definition)=0 then raise exception 'Could not locate the Trophy Machine spotlight odds logic'; end if;
    definition := replace(definition,buy_logic_anchor,buy_logic_replacement);
  end if;
  if position(buy_logic_replacement in definition)=0 then raise exception 'Trophy Machine odds preference could not be applied'; end if;
  if position(buy_condition_replacement in definition)=0 then
    if position(buy_condition_anchor in definition)=0 then raise exception 'Could not locate the Trophy Machine spotlight condition'; end if;
    definition := replace(definition,buy_condition_anchor,buy_condition_replacement);
  end if;
  execute definition;
end
$migration$;

revoke all on function public.bf_trophy_set_spotlight_enabled(boolean) from public,anon,authenticated;
grant execute on function public.bf_trophy_set_spotlight_enabled(boolean) to authenticated;
notify pgrst, 'reload schema';

commit;
