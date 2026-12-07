begin;

do $test$
declare
  board jsonb:=public.bf_trophy_wars_map_art('bamboo');
  state_value jsonb;
  result_value jsonb;
  bot_node text;
  bear_node text;
  north_reserve_remaining integer;
begin
  select edge.value->>0,edge.value->>1
  into bot_node,bear_node
  from jsonb_array_elements(board->'edges') edge(value)
  join jsonb_array_elements(board->'nodes') node(value)
    on node.value->>'id'=edge.value->>0
  where edge.value->>0 like 'b%'
    and edge.value->>1 like 'b%'
    and (node.value->>'row')::integer between 2 and 5
    and coalesce(public.bf_trophy_wars_node_distance(edge.value->>0,'r6c0',2),3)>1
    and coalesce(public.bf_trophy_wars_node_distance(edge.value->>0,'r0c0',2),3)>1
  order by (node.value->>'row')::integer desc,edge.value->>0
  limit 1;
  if bot_node is null or bear_node is null then
    raise exception 'Bamboo map must have a central edge suitable for a bot attack test';
  end if;

  -- A solo bot attacks the Grizzly Bear when it is in range and no player trophy is.
  state_value:=board||jsonb_build_object(
    'active_side','north',
    'moves_used',0,
    'attacks_used',0,
    'attack_used',false,
    'turn_number',2,
    'nodes','[]'::jsonb,
    'forest_bear',jsonb_build_object(
      'active',true,'hp',1,'max_hp',1,'node_id',bear_node,
      'trophy_name','Grizzly Bear',
      'spinner',jsonb_build_object('hit',40,'miss',60,'protect',0,'counter',0)
    ),
    'pieces',jsonb_build_array(
      jsonb_build_object(
        'id','north-bot-piece','side','north','class','defender',
        'hp',2,'max_hp',2,'node_id',bot_node,'trophy_name','Bot Defender'
      ),
      jsonb_build_object(
        'id','south-player-piece','side','south','class','defender',
        'hp',2,'max_hp',2,'node_id','r6c0','trophy_name','South Defender'
      )
    )
  );
  result_value:=public.bf_trophy_wars_bot_turn_without_forest_bear(state_value);
  if result_value->'last_event'->>'kind' is distinct from 'trophy_attacks_forest_bear' then
    raise exception 'Solo bot should attack an in-range Grizzly Bear before ending its turn: %',
      result_value->'last_event';
  end if;
  if result_value->'bot_attack_events'->0->>'target_id' is distinct from 'forest_bear'
    or result_value->'bot_attack_events'->0->>'attacker_odds' is null then
    raise exception 'Solo bot Grizzly Bear attacks must include a replayable spinner result.';
  end if;

  -- Solo bots should spend their available movement actions deploying reserve trophies.
  state_value:=board||jsonb_build_object(
    'active_side','north',
    'moves_used',0,
    'attacks_used',0,
    'attack_used',false,
    'turn_number',11,
    'pieces',jsonb_build_array(
      jsonb_build_object('id','north-reserve-1','side','north','class','defender','hp',2,'node_id',null),
      jsonb_build_object('id','north-reserve-2','side','north','class','ranger','hp',2,'node_id',null),
      jsonb_build_object('id','north-reserve-3','side','north','class','all_rounder','hp',2,'node_id',null),
      jsonb_build_object('id','south-reserve','side','south','class','defender','hp',2,'node_id',null)
    )
  );
  result_value:=public.bf_trophy_wars_bot_turn_without_forest_bear(state_value);
  select count(*)::integer
  into north_reserve_remaining
  from jsonb_array_elements(result_value->'pieces') piece(value)
  where piece.value->>'side'='north'
    and piece.value->>'node_id' is null
    and coalesce((piece.value->>'hp')::integer,0)>0;
  if north_reserve_remaining>=3 then
    raise exception 'Solo bot should deploy reserve trophies when legal home spots are open';
  end if;

  -- A co-op bot teammate also attacks the Bear instead of ignoring the hazard.
  state_value:=board||jsonb_build_object(
    'active_side','south',
    'co_op_status','playing',
    'co_op_left_user_id','bot',
    'co_op_moves','{}'::jsonb,
    'moves_used',0,
    'attacks_used',0,
    'attack_used',false,
    'turn_number',2,
    'base_hp',jsonb_build_object('north',3,'south',3),
    'stats',jsonb_build_object(
      'north',jsonb_build_object('knockouts',0,'base_hits',0),
      'south',jsonb_build_object('knockouts',0,'base_hits',0)
    ),
    'forest_bear',jsonb_build_object(
      'active',true,'hp',1,'max_hp',1,'node_id',bear_node,
      'trophy_name','Grizzly Bear',
      'spinner',jsonb_build_object('hit',40,'miss',60,'protect',0,'counter',0)
    ),
    'pieces',jsonb_build_array(
      jsonb_build_object(
        'id','south-bot-piece','side','south','owner_user_id','bot',
        'class','defender','hp',2,'max_hp',2,'node_id',bot_node,
        'trophy_name','Bot Teammate'
      ),
      jsonb_build_object(
        'id','north-player-piece','side','north','owner_user_id','player',
        'class','defender','hp',2,'max_hp',2,'node_id','r0c0',
        'trophy_name','North Defender'
      )
    )
  );
  result_value:=public.bf_trophy_wars_coop_bot_action(state_value);
  if coalesce((result_value->>'attacks_used')::integer,0)<>1
    or result_value->'co_op_moves'->>'bot' is distinct from '1' then
    raise exception 'Co-op bot should attack the in-range Grizzly Bear before moving: %',
      result_value->'last_event';
  end if;
  if result_value->'bot_attack_events'->0->>'target_id' is distinct from 'forest_bear'
    or result_value->'bot_attack_events'->0->>'attacker_odds' is null then
    raise exception 'Co-op bot Grizzly Bear attacks must include a replayable spinner result.';
  end if;

  -- A co-op bot also prefers a legal reserve deployment over a field-piece move.
  state_value:=board||jsonb_build_object(
    'active_side','south',
    'co_op_status','playing',
    'co_op_left_user_id','bot',
    'co_op_bot_user_id','bot',
    'co_op_moves','{}'::jsonb,
    'moves_used',0,
    'attacks_used',0,
    'attack_used',false,
    'turn_number',11,
    'pieces',jsonb_build_array(
      jsonb_build_object('id','south-bot-reserve','side','south','owner_user_id','bot','class','defender','hp',2,'node_id',null),
      jsonb_build_object('id','north-player-reserve','side','north','owner_user_id','player','class','defender','hp',2,'node_id',null)
    )
  );
  result_value:=public.bf_trophy_wars_coop_bot_action(state_value);
  if result_value->'co_op_moves'->>'bot' is distinct from '1'
    or not exists(
      select 1 from jsonb_array_elements(result_value->'pieces') piece(value)
      where piece.value->>'id'='south-bot-reserve'
        and piece.value->>'node_id' is not null
    ) then
    raise exception 'Co-op bot should deploy a reserve trophy when legal home spots are open';
  end if;

  raise notice 'PASS solo and co-op bots attack the Forest Bear and return replayable spinner outcomes.';
end
$test$;

rollback;
