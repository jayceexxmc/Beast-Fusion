begin;

-- Keep orange totals high enough to scale with a long win streak, while
-- leaving room for the board's eight support pegs, card target, and three
-- reinforced bricks within the 88-peg board limit.
alter table public.bf_peggle_levels
  drop constraint if exists bf_peggle_levels_orange_remaining_check;
alter table public.bf_peggle_levels
  add constraint bf_peggle_levels_orange_remaining_check
    check (orange_remaining between 0 and 76);
alter table public.bf_peggle_levels
  drop constraint if exists bf_peggle_levels_orange_total_check;
alter table public.bf_peggle_levels
  add constraint bf_peggle_levels_orange_total_check
    check (orange_total between 1 and 76);

-- Starting a continued run level adds one objective for every five completed
-- consecutive wins. Fresh runs and non-continued boards remain at 25.
do $start$
declare
  routine record;
  definition text;
  needle text;
  replacement text;
begin
  for routine in
    select p.oid, pg_get_function_identity_arguments(p.oid) as arguments
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'bf_peggle_start'
  loop
    definition := pg_get_functiondef(routine.oid);
    if strpos(definition, 'orange_total_value integer') > 0 then
      continue;
    end if;

    needle := '  card_reward_value jsonb;';
    if strpos(definition, needle) = 0 then
      raise exception 'Unexpected Beast Peggle start variables (%)', routine.arguments;
    end if;
    definition := replace(
      definition,
      needle,
      needle || E'\n  orange_total_value integer;'
    );

    needle := E'  end if;\n\n  if random()<0.05 then';
    if strpos(definition, needle) = 0 then
      raise exception 'Unexpected Beast Peggle start flow (%)', routine.arguments;
    end if;
    replacement := E'  end if;\n\n'
      || '  orange_total_value := case when p_action=''continue'' '
      || 'then least(76,25+coalesce(current_run.current_streak,0)/5) else 25 end;' || E'\n\n'
      || '  if random()<0.05 then';
    definition := replace(definition, needle, replacement);

    needle := '7,25,25';
    if strpos(definition, needle) = 0 then
      raise exception 'Unexpected Beast Peggle objective insert values (%)', routine.arguments;
    end if;
    definition := replace(definition, needle, '7,orange_total_value,orange_total_value');
    execute definition;
  end loop;
end
$start$;

commit;
