begin;

do $$
declare
  board_value jsonb;
  state_value jsonb;
  piece_value jsonb;
  pieces_value jsonb;
  map_id_value text;
  side_value text;
  home_nodes text[];
  start_node text;
  opening_exits integer;
begin
  for map_id_value in
    select map_id from public.bf_trophy_wars_map_layouts
  loop
    board_value:=public.bf_trophy_wars_map_art(map_id_value);
    if exists (
      select 1
      from jsonb_array_elements(board_value->'edges') edge(value)
      where not exists (
        select 1 from jsonb_array_elements(board_value->'nodes') node(value)
        where node.value->>'id'=edge.value->>0
      )
      or not exists (
        select 1 from jsonb_array_elements(board_value->'nodes') node(value)
        where node.value->>'id'=edge.value->>1
      )
    ) then
      raise exception 'Map % has a path pointing to a missing landing spot',map_id_value;
    end if;

    for side_value in select unnest(array['north','south']) loop
      select array_agg(home_node.value)
      into home_nodes
      from jsonb_array_elements_text(board_value->'base_nodes'->side_value) home_node(value);
      if coalesce(cardinality(home_nodes),0)<2 then
        raise exception 'Map % needs at least two % deployment spots',map_id_value,side_value;
      end if;

      select coalesce(jsonb_agg(jsonb_build_object(
        'id',side_value||'-'||home.node_id,'side',side_value,'class','all_rounder',
        'node_id',home.node_id,'hp',1,'movement_bonus',0
      )),'[]'::jsonb)
      into pieces_value
      from unnest(home_nodes) as home(node_id);
      state_value:=board_value||jsonb_build_object('pieces',pieces_value);
      select count(distinct node.value->>'id')
      into opening_exits
      from jsonb_array_elements(board_value->'nodes') node(value)
      cross join jsonb_array_elements(pieces_value) piece(value)
      where not (node.value->>'id'=any(home_nodes))
        and public.bf_trophy_wars_can_move(state_value,piece.value,node.value->>'id');
      if opening_exits<2 then
        raise exception 'Map % gives % fewer than two opening exits when deployment spots are occupied',map_id_value,side_value;
      end if;
    end loop;

    for start_node in
      select home_node.value
      from jsonb_array_elements_text(board_value->'base_nodes'->'north') home_node
      union
      select home_node.value
      from jsonb_array_elements_text(board_value->'base_nodes'->'south') home_node
    loop
      if exists (
        with recursive reachable(node_id) as (
          select start_node
          union
          select case
            when edge.value->>0=reachable.node_id then edge.value->>1
            else edge.value->>0
          end
          from reachable
          join jsonb_array_elements(board_value->'edges') edge(value)
            on edge.value->>0=reachable.node_id or edge.value->>1=reachable.node_id
        )
        select 1
        from jsonb_array_elements(board_value->'nodes') node(value)
        where not exists (
          select 1 from reachable where reachable.node_id=node.value->>'id'
        )
      ) then
        raise exception 'Map % contains a path unreachable from base node %',map_id_value,start_node;
      end if;
    end loop;
  end loop;

  board_value:=public.bf_trophy_wars_map_art('elder');
  if jsonb_array_length(board_value->'nodes')<>21
    or jsonb_array_length(board_value->'edges')<>40 then
    raise exception 'Eldertree Ring should expose 21 nodes and 40 connected paths';
  end if;

  if exists (
    select 1
    from public.bf_trophy_wars_matches
    where status='active'
      and state->>'map_id'='elder'
      and state->'edges' is distinct from board_value->'edges'
  ) then
    raise exception 'An active Eldertree Ring match still has the old path graph';
  end if;

  state_value:=board_value||jsonb_build_object('pieces','[]'::jsonb);
  piece_value:=jsonb_build_object('side','north','class','all_rounder','node_id','e3');
  if not public.bf_trophy_wars_can_move(state_value,piece_value,'e9')
    or not public.bf_trophy_wars_can_move(state_value,piece_value,'e10') then
    raise exception 'The center of the upper ring must connect to both forward lanes';
  end if;

  piece_value:=jsonb_build_object('side','north','class','all_rounder','node_id','e9');
  if not public.bf_trophy_wars_can_move(state_value,piece_value,'e11') then
    raise exception 'The western lane must connect to the center landing';
  end if;

  piece_value:=jsonb_build_object('side','north','class','all_rounder','node_id','e11');
  if not public.bf_trophy_wars_can_move(state_value,piece_value,'e12')
    or not public.bf_trophy_wars_can_move(state_value,piece_value,'e13') then
    raise exception 'The center landing must connect to both lower lanes';
  end if;

  piece_value:=jsonb_build_object('side','north','class','all_rounder','node_id','e17');
  if not public.bf_trophy_wars_can_move(state_value,piece_value,'e14')
    or not public.bf_trophy_wars_can_move(state_value,piece_value,'e15')
    or not public.bf_trophy_wars_can_move(state_value,piece_value,'e16')
    or not public.bf_trophy_wars_can_move(state_value,piece_value,'e18') then
    raise exception 'The lower landing must connect to the surrounding forward lanes';
  end if;
end
$$;

rollback;
