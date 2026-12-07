begin;

alter table public.bf_peggle_levels
  add column if not exists powerup_skip_shots integer not null default 0
    check (powerup_skip_shots between 0 and 1),
  add column if not exists powerup_choice_pending boolean not null default false;

comment on column public.bf_peggle_levels.powerup_skip_shots
  is 'Upcoming shots to skip before spending a confirmed Beast Peggle power-up charge.';
comment on column public.bf_peggle_levels.powerup_choice_pending
  is 'A green-peg charge was earned and must be configured before another shot.';

do $state$
declare
  definition text;
  anchor text;
  replacement text;
begin
  definition := pg_get_functiondef('public.bf_peggle_state(uuid)'::regprocedure);
  if position('powerup_choice_pending' in definition) > 0 then
    return;
  end if;

  anchor := $anchor$'powerup_type',l.powerup_type,'powerup_charges',l.powerup_charges,$anchor$;
  if position(anchor in definition) = 0 then
    raise exception 'Unexpected Beast Peggle state definition; power-up choice fields were not added';
  end if;

  replacement := $replacement$'powerup_type',l.powerup_type,'powerup_charges',l.powerup_charges,
      'powerup_skip_shots',l.powerup_skip_shots,'powerup_choice_pending',l.powerup_choice_pending,$replacement$;
  execute replace(definition, anchor, replacement);
end
$state$;

do $shot$
declare
  definition text;
  anchor text;
  replacement text;
begin
  definition := pg_get_functiondef(
    'public.bf_peggle_apply_shot(uuid,uuid,text,integer,double precision,jsonb)'::regprocedure
  );
  if position('powerup_skip_shots=powerup_skip_shots_value' in definition) > 0 then
    return;
  end if;

  anchor := '  powerup_charges_value integer;' || chr(10) || '  savior_saves_value integer;';
  if position(anchor in definition) = 0 then
    raise exception 'Unexpected Beast Peggle shot variables; power-up timing was not added';
  end if;
  replacement := '  powerup_charges_value integer;' || chr(10)
    || '  powerup_skip_shots_value integer;' || chr(10)
    || '  powerup_choice_pending_value boolean;' || chr(10)
    || '  savior_saves_value integer;';
  definition := replace(definition, anchor, replacement);

  anchor := '  if powerup_charges_value not between 0 and 3 or savior_saves_value not between 0 and 6 then'
    || chr(10) || '    raise exception ''Invalid power-up state'';' || chr(10) || '  end if;';
  if position(anchor in definition) = 0 then
    raise exception 'Unexpected Beast Peggle shot validation; power-up timing was not added';
  end if;
  replacement := anchor || chr(10)
    || '  if jsonb_typeof(p_result->''powerup_skip_shots'') is distinct from ''number''' || chr(10)
    || '    or jsonb_typeof(p_result->''powerup_choice_pending'') is distinct from ''boolean'' then' || chr(10)
    || '    raise exception ''Invalid power-up timing result'';' || chr(10)
    || '  end if;' || chr(10)
    || '  powerup_skip_shots_value:=(p_result->>''powerup_skip_shots'')::integer;' || chr(10)
    || '  powerup_choice_pending_value:=(p_result->>''powerup_choice_pending'')::boolean;' || chr(10)
    || '  if powerup_skip_shots_value is null or powerup_choice_pending_value is null' || chr(10)
    || '    or powerup_skip_shots_value not between 0 and 1' || chr(10)
    || '    or (powerup_choice_pending_value and (state_name<>''active'' or powerup_charges_value<1)) then' || chr(10)
    || '    raise exception ''Invalid power-up timing state'';' || chr(10)
    || '  end if;' || chr(10)
    || '  if (p_result->>''preview_ready'')::boolean and (' || chr(10)
    || '    l.powerup_type<>''marker'' or powerup_charges_value<1' || chr(10)
    || '    or powerup_skip_shots_value>0 or powerup_choice_pending_value' || chr(10)
    || '  ) then raise exception ''Invalid marker preview state''; end if;';
  definition := replace(definition, anchor, replacement);

  anchor := '      powerup_charges=powerup_charges_value,' || chr(10)
    || '      savior_saves_remaining=savior_saves_value,';
  if position(anchor in definition) = 0 then
    raise exception 'Unexpected Beast Peggle shot update; power-up timing was not persisted';
  end if;
  replacement := '      powerup_charges=powerup_charges_value,' || chr(10)
    || '      powerup_skip_shots=powerup_skip_shots_value,' || chr(10)
    || '      powerup_choice_pending=powerup_choice_pending_value,' || chr(10)
    || '      savior_saves_remaining=savior_saves_value,';
  execute replace(definition, anchor, replacement);
end
$shot$;

create or replace function public.bf_peggle_configure_powerup(
  p_user uuid,
  p_level_id uuid,
  p_version integer,
  p_powerup text,
  p_skip_shots integer
)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  l public.bf_peggle_levels;
begin
  if p_user is null or p_level_id is null or p_version<1
    or p_powerup not in ('marker','cannon','acidifier','shotgun','savior')
    or p_skip_shots not in (0,1) then
    raise exception 'Invalid Beast Peggle power-up choice';
  end if;

  select * into l
    from public.bf_peggle_levels
    where id=p_level_id and user_id=p_user
    for update;
  if l.id is null then raise exception 'Beast Peggle level not found'; end if;
  if l.status<>'active' or l.version<>p_version then
    raise exception 'Conflict: The level changed on another device';
  end if;
  if not l.powerup_choice_pending or l.powerup_charges<1 then
    raise exception 'Conflict: No new power-up charge is awaiting selection';
  end if;

  update public.bf_peggle_levels
  set powerup_type=p_powerup,
      powerup_skip_shots=p_skip_shots,
      powerup_choice_pending=false,
      preview_ready=(p_powerup='marker' and p_skip_shots=0 and powerup_charges>0),
      version=version+1
  where id=l.id;

  return public.bf_peggle_state(p_user);
end
$$;

revoke all on function public.bf_peggle_configure_powerup(uuid,uuid,integer,text,integer)
  from public,anon,authenticated;
grant execute on function public.bf_peggle_configure_powerup(uuid,uuid,integer,text,integer)
  to service_role;

notify pgrst,'reload schema';
commit;
