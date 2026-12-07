begin;

do $$
declare
  empty_draft jsonb:='[null,null,null]'::jsonb;
  too_many_slots jsonb:='[null,null,null,null]'::jsonb;
  start_definition text;
  update_definition text;
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='bf_trophy_wars_coop_lobbies'
      and column_name='selection_deadline_at'
  ) then raise exception 'Co-op lobby selection deadline column is missing'; end if;

  perform public.bf_trophy_wars_coop_validate_roster_draft(
    '00000000-0000-0000-0000-000000000001'::uuid,empty_draft
  );

  begin
    perform public.bf_trophy_wars_coop_validate_roster_draft(
      '00000000-0000-0000-0000-000000000001'::uuid,
      '[{"trophy_id":"00000000-0000-0000-0000-000000000001","form":"standard","class":"defender"}]'::jsonb
    );
    raise exception 'Expected unowned trophy draft rejection';
  exception when others then
    if sqlerrm<>'Your lineup includes a trophy you do not own' then raise; end if;
  end;

  begin
    perform public.bf_trophy_wars_coop_validate_roster_draft(
      '00000000-0000-0000-0000-000000000001'::uuid,too_many_slots
    );
    raise exception 'Expected oversized co-op draft rejection';
  exception when others then
    if sqlerrm='Expected oversized co-op draft rejection' then raise; end if;
  end;

  select pg_get_functiondef('public.bf_trophy_wars_coop_lobby_start(uuid)'::regprocedure)
    into start_definition;
  if position('selection_deadline_at' in start_definition)=0
    or position('host_confirmed' in start_definition)=0 then
    raise exception 'Co-op match start does not enforce lineup confirmation and timeout';
  end if;

  select pg_get_functiondef('public.bf_trophy_wars_coop_lobby_update_selection(uuid,jsonb,boolean)'::regprocedure)
    into update_definition;
  if position('bf_trophy_wars_coop_validate_roster_draft' in update_definition)=0
    or position('host_confirmed' in update_definition)=0 then
    raise exception 'Co-op selection update is missing draft validation or confirmation';
  end if;
end
$$;

rollback;
