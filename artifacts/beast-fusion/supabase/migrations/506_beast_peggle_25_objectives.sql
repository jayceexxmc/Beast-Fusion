begin;

-- Existing runs keep their 12-target boards. New levels begin with 25
-- objectives, matching the arcade-style round shown in the reference.
alter table public.bf_peggle_levels
  add column if not exists orange_total integer not null default 12;

alter table public.bf_peggle_levels
  alter column orange_remaining set default 25;

alter table public.bf_peggle_levels
  drop constraint if exists bf_peggle_levels_orange_remaining_check;

alter table public.bf_peggle_levels
  add constraint bf_peggle_levels_orange_remaining_check
    check (orange_remaining between 0 and 25);

alter table public.bf_peggle_levels
  drop constraint if exists bf_peggle_levels_orange_total_check;

alter table public.bf_peggle_levels
  add constraint bf_peggle_levels_orange_total_check
    check (orange_total between 1 and 25);

-- The state RPC is the source of truth for both web and mobile clients.
do $state$
declare
  definition text;
  needle text;
  replacement text;
begin
  definition := pg_get_functiondef('public.bf_peggle_state(uuid)'::regprocedure);
  if strpos(definition, '''orange_total''') > 0 then
    return;
  end if;
  needle := $needle$'orange_remaining',l.orange_remaining,$needle$;
  if strpos(definition, needle) = 0 then
    raise exception 'Unexpected Beast Peggle state definition; objective migration was not applied';
  end if;
  replacement := $replacement$'orange_remaining',l.orange_remaining,'orange_total',l.orange_total,$replacement$;
  execute replace(definition, needle, replacement);
end
$state$;

-- Preserve the legacy four-argument RPC while making every new run and
-- continued level use 25 targets. Existing level rows retain orange_total=12.
do $start$
declare
  routine record;
  definition text;
  column_needle text := 'balls_remaining,orange_remaining';
begin
  for routine in
    select p.oid, pg_get_function_identity_arguments(p.oid) as arguments
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'bf_peggle_start'
  loop
    definition := pg_get_functiondef(routine.oid);
    if strpos(definition, 'orange_total') > 0 then
      continue;
    end if;
    if strpos(definition, column_needle) = 0 then
      raise exception 'Unexpected Beast Peggle start definition (%)', routine.arguments;
    end if;
    definition := replace(
      definition,
      column_needle,
      'balls_remaining,orange_remaining,orange_total'
    );

    if strpos(definition, '10,12,p_powerup') > 0 then
      definition := replace(definition, '10,12,p_powerup', '10,25,25,p_powerup');
    elsif strpos(definition, '10,12' || chr(10)) > 0 then
      definition := replace(definition, '10,12' || chr(10), '10,25,25' || chr(10));
    else
      raise exception 'Unexpected Beast Peggle start values (%)', routine.arguments;
    end if;
    execute definition;
  end loop;
end
$start$;

commit;
