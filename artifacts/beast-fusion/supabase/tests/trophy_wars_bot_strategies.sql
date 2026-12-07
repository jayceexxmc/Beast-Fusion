begin;

do $$
declare
  board jsonb:=public.bf_trophy_wars_map_art('ridgeback');
  state_value jsonb;
  result_value jsonb;
  move_value jsonb;
  strategy_value text;
  victim_node text;
  victim_neighbors text[];
  victim_row integer;
  upper_node text;
  lower_node text;
  source_node text;
  strategy_name text;
  strategy_names text[]:=array['aggressive','defender','mixed'];
begin
  -- Every solo match gets one persistent, randomly assigned strategy.
  state_value:=board||jsonb_build_object('winner',null,'pieces','[]'::jsonb);
  result_value:=public.bf_trophy_wars_bot_turn_without_forest_bear(state_value);
  strategy_value:=result_value->>'bot_strategy';
  if strategy_value is null or strategy_value not in ('aggressive','defender','mixed') then
    raise exception 'Solo bot must receive a recognized strategy: %',result_value;
  end if;
  result_value:=public.bf_trophy_wars_bot_turn_without_forest_bear(result_value);
  if result_value->>'bot_strategy' is distinct from strategy_value then
    raise exception 'Solo bot strategy must remain fixed for the match';
  end if;

  -- The co-op teammate bot gets its own persistent strategy.
  state_value:=board||jsonb_build_object(
    'winner',null,
    'active_side','south',
    'co_op_bot_user_id','strategy-test-bot',
    'co_op_moves','{}'::jsonb,
    'moves_used',0,
    'attacks_used',0,
    'pieces','[]'::jsonb
  );
  result_value:=public.bf_trophy_wars_coop_bot_action(state_value);
  strategy_value:=result_value->>'co_op_bot_strategy';
  if strategy_value is null or strategy_value not in ('aggressive','defender','mixed') then
    raise exception 'Co-op bot must receive a recognized strategy: %',result_value;
  end if;
  result_value:=jsonb_set(result_value,'{co_op_moves}','{}'::jsonb,true);
  result_value:=public.bf_trophy_wars_coop_bot_action(result_value);
  if result_value->>'co_op_bot_strategy' is distinct from strategy_value then
    raise exception 'Co-op bot strategy must remain fixed for the match';
  end if;

  -- All three styles must choose a legal move from the live map.
  state_value:=board||jsonb_build_object(
    'pieces',jsonb_build_array(
      jsonb_build_object('id','north-reserve','side','north','class','all_rounder','node_id',null,'hp',1)
    ),
    'powerups','[]'::jsonb
  );
  foreach strategy_name in array strategy_names loop
    move_value:=public.bf_trophy_wars_bot_choose_move(
      state_value,'north',null,strategy_name,false,false,false
    );
    if move_value is null
      or move_value->>'piece_id' is distinct from 'north-reserve'
      or move_value->>'to' is null
      or not public.bf_trophy_wars_can_move(
        state_value,state_value->'pieces'->0,move_value->>'to'
      ) then
      raise exception 'Strategy % did not choose a legal reserve deployment: %',strategy_name,move_value;
    end if;
  end loop;

  -- Pick an actual map node and its opposite-row neighbors for a surround tactic.
  select candidate.node_id,
    array[
      (array_agg(distinct candidate.neighbor_id order by candidate.neighbor_id)
        filter (where candidate.neighbor_row<candidate.victim_row))[1],
      (array_agg(distinct candidate.neighbor_id order by candidate.neighbor_id)
        filter (where candidate.neighbor_row>candidate.victim_row))[1]
    ],
    candidate.victim_row
  into victim_node,victim_neighbors,victim_row
  from (
    select victim.value->>'id' as node_id,
      (victim.value->>'row')::integer as victim_row,
      neighbor.value->>'id' as neighbor_id,
      (neighbor.value->>'row')::integer as neighbor_row
    from jsonb_array_elements(board->'nodes') victim(value)
    join jsonb_array_elements(board->'edges') edge(value)
      on edge.value->>0=victim.value->>'id' or edge.value->>1=victim.value->>'id'
    join jsonb_array_elements(board->'nodes') neighbor(value)
      on neighbor.value->>'id'=case
        when edge.value->>0=victim.value->>'id' then edge.value->>1
        else edge.value->>0
      end
    where not exists (
      select 1 from jsonb_array_elements_text(board->'base_nodes'->'north') base_node
      where base_node.value=victim.value->>'id'
    )
      and not exists (
        select 1 from jsonb_array_elements_text(board->'base_nodes'->'south') base_node
        where base_node.value=victim.value->>'id'
      )
      and not exists (
        select 1 from jsonb_array_elements_text(board->'base_nodes'->'north') base_node
        where base_node.value=neighbor.value->>'id'
      )
      and not exists (
        select 1 from jsonb_array_elements_text(board->'base_nodes'->'south') base_node
        where base_node.value=neighbor.value->>'id'
      )
  ) candidate
  group by candidate.node_id,candidate.victim_row
  having count(distinct candidate.neighbor_id)
      filter (where candidate.neighbor_row<candidate.victim_row)>=1
     and count(distinct candidate.neighbor_id)
      filter (where candidate.neighbor_row>candidate.victim_row)>=1
  order by candidate.node_id
  limit 1;
  select node.value->>'id' into upper_node
  from jsonb_array_elements(board->'nodes') node(value)
  where node.value->>'id'=any(victim_neighbors)
    and (node.value->>'row')::integer<victim_row
  limit 1;
  select node.value->>'id' into lower_node
  from jsonb_array_elements(board->'nodes') node(value)
  where node.value->>'id'=any(victim_neighbors)
    and (node.value->>'row')::integer>victim_row
  limit 1;

  state_value:=board||jsonb_build_object(
    'pieces',jsonb_build_array(
      jsonb_build_object('id','south-victim','side','south','class','defender','node_id',victim_node,'hp',2),
      jsonb_build_object('id','north-guard','side','north','class','all_rounder','node_id',upper_node,'hp',1),
      jsonb_build_object('id','north-mover','side','north','class','all_rounder','node_id',null,'hp',1)
    ),
    'powerups','[]'::jsonb
  );
  select candidate.value->>'id' into source_node
  from jsonb_array_elements(board->'nodes') candidate(value)
  where candidate.value->>'id' not in (victim_node,upper_node,lower_node)
    and exists (
      select 1
      from jsonb_array_elements(board->'edges') edge(value)
      where (edge.value->>0=candidate.value->>'id' and edge.value->>1=lower_node)
         or (edge.value->>1=candidate.value->>'id' and edge.value->>0=lower_node)
    )
    and public.bf_trophy_wars_can_move(
      state_value,
      jsonb_build_object('id','north-mover','side','north','class','all_rounder','node_id',candidate.value->>'id','hp',1),
      lower_node
    )
  limit 1;
  if source_node is null then
    raise exception 'Could not derive a legal map path for the surround tactic';
  end if;

  state_value:=jsonb_set(state_value,'{pieces,2,node_id}',to_jsonb(source_node),true);
  if coalesce(public.bf_trophy_wars_bot_surround_score(state_value,'north-mover',lower_node),0)<1 then
    raise exception 'Bot surround scoring missed a legal opposite-row surround';
  end if;
  move_value:=public.bf_trophy_wars_bot_choose_move(
    state_value,'north',null,'mixed',false,false,false
  );
  if move_value is null
    or coalesce(public.bf_trophy_wars_bot_surround_score(
      state_value,move_value->>'piece_id',move_value->>'to'
    ),0)<1 then
    raise exception 'Mixed strategy should prioritize a safe winning surround: chosen %, score %, source %',
      move_value,coalesce(public.bf_trophy_wars_bot_surround_score(
        state_value,move_value->>'piece_id',move_value->>'to'
      ),0),source_node;
  end if;

  state_value:=jsonb_set(state_value,'{pieces,0,class}',to_jsonb('leaper'::text),true);
  if coalesce(public.bf_trophy_wars_bot_surround_score(state_value,'north-mover',lower_node),0)<>0 then
    raise exception 'Bot surround tactics must not target Leapers';
  end if;

  raise notice 'PASS Trophy Wars randomized persistent bot styles, legal deployments, and surround tactics.';
end
$$;

rollback;
