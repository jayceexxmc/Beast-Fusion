begin;

create or replace function public.bf_trophy_wars_resolve_board_rules(p_state jsonb)
returns jsonb
language plpgsql volatile
set search_path=public,pg_temp
as $$
declare
  state_value jsonb:=public.bf_trophy_wars_resolve_surrounds(p_state);
  north_blocked boolean:=false;
  south_blocked boolean:=false;
  north_spawns jsonb:=coalesce(state_value->'base_nodes'->'north','[]'::jsonb);
  south_spawns jsonb:=coalesce(state_value->'base_nodes'->'south','[]'::jsonb);
  actor_id text;
  actor_side text;
  winner_value text;
  blocked_side text;
  message_value text;
begin
  if state_value->>'winner' is not null then return state_value; end if;

  north_blocked:=
    jsonb_typeof(north_spawns)='array'
    and jsonb_array_length(north_spawns)>0
    and exists(
      select 1 from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) piece(value)
      where piece.value->>'side'='north'
        and coalesce((piece.value->>'hp')::integer,0)>0
        and piece.value->>'node_id' is null
    )
    and not exists(
      select 1 from jsonb_array_elements_text(north_spawns) spawn(value)
      where not exists(
        select 1 from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) enemy(value)
        where enemy.value->>'side'='south'
          and coalesce((enemy.value->>'hp')::integer,0)>0
          and enemy.value->>'node_id'=spawn.value
      )
    );

  south_blocked:=
    jsonb_typeof(south_spawns)='array'
    and jsonb_array_length(south_spawns)>0
    and exists(
      select 1 from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) piece(value)
      where piece.value->>'side'='south'
        and coalesce((piece.value->>'hp')::integer,0)>0
        and piece.value->>'node_id' is null
    )
    and not exists(
      select 1 from jsonb_array_elements_text(south_spawns) spawn(value)
      where not exists(
        select 1 from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) enemy(value)
        where enemy.value->>'side'='north'
          and coalesce((enemy.value->>'hp')::integer,0)>0
          and enemy.value->>'node_id'=spawn.value
      )
    );

  if not north_blocked and not south_blocked then return state_value; end if;

  if north_blocked and south_blocked then
    actor_id:=coalesce(state_value->'last_event'->>'piece_id',state_value->'last_event'->>'attacker_id');
    select piece.value->>'side' into actor_side
    from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) piece(value)
    where piece.value->>'id'=actor_id
    limit 1;
    winner_value:=coalesce(actor_side,state_value->>'active_side','south');
    blocked_side:='both';
    message_value:='Both teams have reserve trophies but every deployment spot is occupied by enemies.';
  elsif north_blocked then
    winner_value:='south';
    blocked_side:='north';
    message_value:='North cannot deploy: enemies occupy every North deployment spot. South wins.';
  else
    winner_value:='north';
    blocked_side:='south';
    message_value:='South cannot deploy: enemies occupy every South deployment spot. North wins.';
  end if;

  return state_value||jsonb_build_object(
    'winner',winner_value,
    'last_event',jsonb_build_object(
      'kind','deployment_blocked',
      'blocked_side',blocked_side,
      'message',message_value
    )
  );
end
$$;

revoke all on function public.bf_trophy_wars_resolve_board_rules(jsonb)
  from public,anon,authenticated;

create temporary table bf_trophy_wars_deployment_patches (
  sequence integer primary key,
  routine_signature text not null,
  old_text text not null,
  new_text text not null,
  expected_occurrences integer not null
) on commit drop;

insert into pg_temp.bf_trophy_wars_deployment_patches values
(10,'public.bf_trophy_wars_bot_turn_without_forest_bear(jsonb)',
$old$public.bf_trophy_wars_resolve_surrounds(state_value)$old$,
$new$public.bf_trophy_wars_resolve_board_rules(state_value)$new$,1),
(20,'public.bf_trophy_wars_action(uuid,uuid,text,jsonb)',
$old$public.bf_trophy_wars_resolve_surrounds(state_value)$old$,
$new$public.bf_trophy_wars_resolve_board_rules(state_value)$new$,1),
(30,'public.bf_trophy_wars_coop_action(uuid,uuid,text,jsonb)',
$old$public.bf_trophy_wars_resolve_surrounds(state_value)$old$,
$new$public.bf_trophy_wars_resolve_board_rules(state_value)$new$,4),
(40,'public.bf_trophy_wars_coop_bot_action(jsonb)',
$old$public.bf_trophy_wars_resolve_surrounds(state_value)$old$,
$new$public.bf_trophy_wars_resolve_board_rules(state_value)$new$,1);

do $patch$
declare
  routine_row record;
  patch_row record;
  routine_oid oid;
  definition text;
  revised_definition text;
  occurrences integer;
begin
  for routine_row in
    select routine_signature,min(sequence) as first_sequence
    from pg_temp.bf_trophy_wars_deployment_patches
    group by routine_signature
    order by min(sequence)
  loop
    routine_oid:=to_regprocedure(routine_row.routine_signature);
    if routine_oid is null then
      raise exception 'Trophy Wars migration could not find routine %',routine_row.routine_signature;
    end if;
    definition:=pg_get_functiondef(routine_oid);
    revised_definition:=definition;
    for patch_row in
      select * from pg_temp.bf_trophy_wars_deployment_patches
      where routine_signature=routine_row.routine_signature
      order by sequence
    loop
      occurrences:=(length(revised_definition)-length(replace(revised_definition,patch_row.old_text,'')))
        /length(patch_row.old_text);
      if occurrences<>patch_row.expected_occurrences then
        raise exception 'Trophy Wars migration expected % copies of an anchor in %, found %',
          patch_row.expected_occurrences,patch_row.routine_signature,occurrences;
      end if;
      revised_definition:=replace(revised_definition,patch_row.old_text,patch_row.new_text);
    end loop;
    execute revised_definition;
  end loop;
end
$patch$;

drop table pg_temp.bf_trophy_wars_deployment_patches;

notify pgrst,'reload schema';
commit;
