begin;

-- New levels start with seven balls. Existing level rows are not changed.
alter table public.bf_peggle_levels
  alter column balls_remaining set default 7;

-- Keep both the legacy and power-up-aware start RPCs aligned. These shared
-- entry points create levels for web and mobile, including continued runs.
do $start$
declare
  routine record;
  definition text;
begin
  for routine in
    select p.oid, pg_get_function_identity_arguments(p.oid) as arguments
    from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='bf_peggle_start'
  loop
    definition:=pg_get_functiondef(routine.oid);
    if strpos(definition,'7,25,25')>0 then
      continue;
    end if;
    if strpos(definition,'10,25,25')=0 then
      raise exception 'Unexpected Beast Peggle start values (%)',routine.arguments;
    end if;
    execute replace(definition,'10,25,25','7,25,25');
  end loop;
end
$start$;

commit;
