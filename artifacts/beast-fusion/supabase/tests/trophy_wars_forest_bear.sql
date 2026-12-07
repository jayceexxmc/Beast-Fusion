begin;

do $$
declare
  board jsonb:=public.bf_trophy_wars_map_art('ridgeback');
  state_value jsonb;
  seeded_state jsonb;
  bear_value jsonb;
  attacker jsonb;
  guard_piece jsonb;
  pieces_value jsonb;
  hit_bonus integer;
  attempt integer;
  starting_turn integer;
  starting_bear_node text;
  attacker_node text;
  guard_node text;
  move_source_node text;
  target_node text;
begin
  if not exists(
    select 1 from public.bf_trophy_wars_map_layouts
    where map_id='ridgeback' and realm='forest'
  ) then
    raise exception 'Existing Trophy Wars maps must stay in the Forest Realm';
  end if;

  seeded_state:=board||jsonb_build_object(
    'map_id','ridgeback','turn_number',1,'pieces','[]'::jsonb,'powerups','[]'::jsonb,'winner',null
  );
  seeded_state:=public.bf_trophy_wars_forest_bear_turn(seeded_state);
  starting_turn:=(seeded_state->>'forest_bear_spawn_turn')::integer;
  if starting_turn not between 2 and 10 or seeded_state->'forest_bear' is not null then
    raise exception 'The bear spawn turn must be selected from turns 2 through 10';
  end if;

  state_value:=board||jsonb_build_object(
    'map_id','ridgeback','turn_number',1,'forest_bear_spawn_turn',2,
    'pieces','[]'::jsonb,'powerups','[]'::jsonb,'winner',null
  );
  state_value:=public.bf_trophy_wars_forest_bear_turn(state_value);
  if state_value->'forest_bear' is not null then
    raise exception 'The Forest Bear must not spawn before the selected turn';
  end if;
  state_value:=jsonb_set(state_value,'{turn_number}','2'::jsonb,true);
  state_value:=public.bf_trophy_wars_forest_bear_turn(state_value);
  bear_value:=state_value->'forest_bear';
  if not coalesce((bear_value->>'active')::boolean,false)
    or coalesce((bear_value->>'hp')::integer,0)<>1
    or coalesce((bear_value->'spinner'->>'hit')::integer,0)<>40
    or coalesce((bear_value->'spinner'->>'miss')::integer,0)<>60
    or coalesce((bear_value->'spinner'->>'protect')::integer,0)<>0
    or coalesce((bear_value->'spinner'->>'counter')::integer,0)<>0
    or bear_value->>'image_path' is null then
    raise exception 'The Grizzly Bear should spawn with its catalog art, one hit, and fixed 40/60 odds';
  end if;
  if exists(
    select 1 from jsonb_array_elements_text(state_value->'base_nodes'->'north') node
    where node.value=bear_value->>'node_id'
  ) or exists(
    select 1 from jsonb_array_elements_text(state_value->'base_nodes'->'south') node
    where node.value=bear_value->>'node_id'
  ) then
    raise exception 'The Grizzly Bear must spawn away from both bases';
  end if;

  select edge.value->>0,edge.value->>1
    into starting_bear_node,attacker_node
  from jsonb_array_elements(board->'edges') edge(value)
  where not exists(
      select 1 from jsonb_array_elements_text(board->'base_nodes'->'north') base_node
      where base_node.value=edge.value->>0 or base_node.value=edge.value->>1
    )
    and not exists(
      select 1 from jsonb_array_elements_text(board->'base_nodes'->'south') base_node
      where base_node.value=edge.value->>0 or base_node.value=edge.value->>1
    )
  order by edge.value->>0,edge.value->>1
  limit 1;
  if starting_bear_node is null or attacker_node is null then
    raise exception 'The Forest map needs an interior edge for the attack test';
  end if;
  select node.value->>'id' into guard_node
  from jsonb_array_elements(board->'nodes') node(value)
  where public.bf_trophy_wars_node_distance(starting_bear_node,node.value->>'id',80)>=3
  order by public.bf_trophy_wars_node_distance(starting_bear_node,node.value->>'id',80) desc
  limit 1;
  if guard_node is null then raise exception 'The test map needs a distant trophy node'; end if;

  attacker:=jsonb_build_object(
    'id','test-south','side','south','trophy_id','test','trophy_name','Test trophy',
    'form','standard','class','offenser','node_id',attacker_node,'hp',1,'max_hp',1,
    'damage_bonus',0,'movement_bonus',0,'hit_bonus',0,'counter_bonus',0,'knockouts',0
  );
  guard_piece:=jsonb_build_object(
    'id','test-north','side','north','trophy_id','test','trophy_name','Guard trophy',
    'form','standard','class','defender','node_id',guard_node,'hp',2,'max_hp',2,
    'damage_bonus',0,'movement_bonus',0,'hit_bonus',0,'counter_bonus',0,'knockouts',0
  );
  pieces_value:=jsonb_build_array(attacker,guard_piece);
  state_value:=board||jsonb_build_object(
    'map_id','ridgeback','turn_number',2,'forest_bear_spawn_turn',2,
    'forest_bear',bear_value||jsonb_build_object('node_id',starting_bear_node),
    'pieces',pieces_value,'powerups','[]'::jsonb,'winner',null
  );
  if public.bf_trophy_wars_can_move(state_value,attacker,starting_bear_node) then
    raise exception 'Trophies must not move onto the Grizzly Bear landing spot';
  end if;

  for attempt in 1..100 loop
    state_value:=public.bf_trophy_wars_apply_attack(state_value,'test-south','forest_bear',null);
    if not coalesce((state_value->'forest_bear'->>'active')::boolean,false) then exit; end if;
  end loop;
  if coalesce((state_value->'forest_bear'->>'active')::boolean,true) then
    raise exception 'A successful trophy hit should defeat the one-hit Grizzly Bear';
  end if;
  select coalesce((piece.value->>'hit_bonus')::integer,0) into hit_bonus
  from jsonb_array_elements(state_value->'pieces') piece(value)
  where piece.value->>'id'='test-south';
  if hit_bonus<>10 then
    raise exception 'Defeating the Grizzly Bear should grant exactly +10 hit bonus';
  end if;

  select source.value->>'id',target.value->>'id'
    into move_source_node,target_node
  from jsonb_array_elements(board->'nodes') source(value)
  cross join jsonb_array_elements(board->'nodes') target(value)
  where source.value->>'id'<>target.value->>'id'
    and public.bf_trophy_wars_node_distance(source.value->>'id',target.value->>'id',80)=2
    and not exists(
      select 1 from jsonb_array_elements_text(board->'base_nodes'->'north') base_node
      where base_node.value in (source.value->>'id',target.value->>'id')
    )
    and not exists(
      select 1 from jsonb_array_elements_text(board->'base_nodes'->'south') base_node
      where base_node.value in (source.value->>'id',target.value->>'id')
    )
  order by source.value->>'id',target.value->>'id'
  limit 1;
  if move_source_node is null or target_node is null then
    raise exception 'The Forest map needs a two-edge interior path';
  end if;
  select node.value->>'id' into guard_node
  from jsonb_array_elements(board->'nodes') node(value)
  where public.bf_trophy_wars_node_distance(move_source_node,node.value->>'id',80)>2
  order by public.bf_trophy_wars_node_distance(move_source_node,node.value->>'id',80) desc
  limit 1;
  if guard_node is null then raise exception 'The Forest map needs a distant trophy node'; end if;
  guard_piece:=guard_piece||jsonb_build_object('node_id',guard_node);

  state_value:=board||jsonb_build_object(
    'map_id','ridgeback','turn_number',2,'forest_bear_spawn_turn',2,
    'forest_bear',bear_value||jsonb_build_object('node_id',move_source_node),
    'pieces',jsonb_build_array(
      jsonb_build_object('id','nearest-south','side','south','trophy_name','Nearest','node_id',target_node,'hp',2,'max_hp',2),
      guard_piece
    ),
    'powerups','[]'::jsonb,'winner',null
  );
  state_value:=public.bf_trophy_wars_forest_bear_turn(state_value);
  bear_value:=state_value->'forest_bear';
  if public.bf_trophy_wars_node_distance(move_source_node,bear_value->>'node_id',80)<>1 then
    raise exception 'The Grizzly Bear should move exactly one space toward its closest trophy';
  end if;
  if state_value->'last_event'->>'kind'<>'forest_bear_attack'
    or state_value->'last_event'->>'outcome' not in ('hit','miss')
    or coalesce((state_value->'last_event'->>'damage')::integer,-1) not in (0,1) then
    raise exception 'The Grizzly Bear should attack with only its fixed hit or miss outcome';
  end if;
end
$$;

rollback;
