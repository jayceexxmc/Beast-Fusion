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
      select 1 from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) piece(value)
      where piece.value->>'side'='north'
        and coalesce((piece.value->>'hp')::integer,0)>0
        and piece.value->>'node_id' is not null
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
      select 1 from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) piece(value)
      where piece.value->>'side'='south'
        and coalesce((piece.value->>'hp')::integer,0)>0
        and piece.value->>'node_id' is not null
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
    message_value:='Both teams have no living trophies on the field, and enemies occupy every deployment spot.';
  elsif north_blocked then
    winner_value:='south';
    blocked_side:='north';
    message_value:='North has no living trophies on the field, and enemies occupy every North deployment spot. South wins.';
  else
    winner_value:='north';
    blocked_side:='south';
    message_value:='South has no living trophies on the field, and enemies occupy every South deployment spot. North wins.';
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

do $bot_deploy_priority$
declare
  definition text;
  old_text text:='order by case when seek_powerup and exists(';
  new_text text:='order by case when p.value->>''node_id'' is null then 0 else 1 end,'||
    chr(10)||'        case when seek_powerup and exists(';
  occurrences integer;
begin
  definition:=pg_get_functiondef(
    'public.bf_trophy_wars_bot_turn_without_forest_bear(jsonb)'::regprocedure
  );
  occurrences:=(length(definition)-length(replace(definition,old_text,'')))/length(old_text);
  if occurrences<>1 then
    raise exception 'Expected one solo bot move-priority anchor, found %',occurrences;
  end if;
  execute replace(definition,old_text,new_text);

  definition:=pg_get_functiondef('public.bf_trophy_wars_coop_bot_action(jsonb)'::regprocedure);
  occurrences:=(length(definition)-length(replace(definition,old_text,'')))/length(old_text);
  if occurrences<>1 then
    raise exception 'Expected one co-op bot move-priority anchor, found %',occurrences;
  end if;
  execute replace(definition,old_text,new_text);
end
$bot_deploy_priority$;

notify pgrst,'reload schema';
commit;
