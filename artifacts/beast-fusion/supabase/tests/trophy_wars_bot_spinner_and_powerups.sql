begin;

do $test$
declare
  board jsonb:=public.bf_trophy_wars_map_art('bamboo');
  state_value jsonb;
  result_value jsonb;
  bot_piece jsonb;
  attack_source_node text;
  attack_target_node text;
  powerup_node text;
  attempt integer;
  collected boolean:=false;
begin
  select edge.value->>0,edge.value->>1 into attack_source_node,attack_target_node
  from jsonb_array_elements(coalesce(board->'edges','[]'::jsonb)) edge(value)
  where public.bf_trophy_wars_node_distance(edge.value->>0,edge.value->>1,1)=1
  limit 1;
  if attack_source_node is null or attack_target_node is null then
    raise exception 'Test map does not provide an adjacent node pair.';
  end if;

  -- Solo bots retain each rolled attack even when a later move replaces last_event.
  state_value:=board||jsonb_build_object(
    'active_side','north','turn_number',3,'moves_used',0,'attacks_used',0,'attack_used',false,
    'base_hp',jsonb_build_object('north',3,'south',3),
    'stats',jsonb_build_object(
      'north',jsonb_build_object('knockouts',0,'base_hits',0),
      'south',jsonb_build_object('knockouts',0,'base_hits',0)
    ),
    'pieces',jsonb_build_array(
      jsonb_build_object(
        'id','north-bot','side','north','class','defender','hp',2,'max_hp',2,
        'node_id',attack_source_node,'trophy_name','North Bot','form','standard',
        'attack_bonus_stacks',0,'defense_bonus_stacks',0,'hit_bonus',0,'counter_bonus',0,
        'damage_bonus',0,'movement_bonus',0,'knockouts',0
      ),
      jsonb_build_object(
        'id','north-ally','side','north','class','defender','hp',2,'max_hp',2,
        'node_id','b1','trophy_name','North Ally','form','standard',
        'attack_bonus_stacks',0,'defense_bonus_stacks',0,'hit_bonus',0,'counter_bonus',0,
        'damage_bonus',0,'movement_bonus',0,'knockouts',0
      ),
      jsonb_build_object(
        'id','south-player','side','south','class','defender','hp',2,'max_hp',2,
        'node_id',attack_target_node,'trophy_name','South Player','form','standard',
        'attack_bonus_stacks',0,'defense_bonus_stacks',0,'hit_bonus',0,'counter_bonus',0,
        'damage_bonus',0,'movement_bonus',0,'knockouts',0
      )
    )
  );
  result_value:=public.bf_trophy_wars_bot_turn_without_forest_bear(state_value);
  if jsonb_array_length(coalesce(result_value->'bot_attack_events','[]'::jsonb))<1 then
    raise exception 'Solo bot attack was not recorded for spinner replay: %',result_value->'last_event';
  end if;
  if result_value->'bot_attack_events'->0->>'attacker_odds' is null
    or result_value->'bot_attack_events'->0->>'event_id' is null then
    raise exception 'Recorded bot attack is missing spinner odds or an event id.';
  end if;

  -- The co-op bot records its attack before moving, for the same replay UI.
  state_value:=board||jsonb_build_object(
    'active_side','south','turn_number',3,'moves_used',0,'attacks_used',0,'attack_used',false,
    'co_op_status','bot','co_op_bot_user_id','coop-bot','co_op_moves','{}'::jsonb,
    'base_hp',jsonb_build_object('north',3,'south',3),
    'stats',jsonb_build_object(
      'north',jsonb_build_object('knockouts',0,'base_hits',0),
      'south',jsonb_build_object('knockouts',0,'base_hits',0)
    ),
    'pieces',jsonb_build_array(
      jsonb_build_object(
        'id','south-coop-bot','side','south','owner_user_id','coop-bot',
        'class','defender','hp',2,'max_hp',2,'node_id',attack_source_node,'trophy_name','Co-op Bot',
        'form','standard','attack_bonus_stacks',0,'defense_bonus_stacks',0,
        'hit_bonus',0,'counter_bonus',0,'damage_bonus',0,'movement_bonus',0,'knockouts',0
      ),
      jsonb_build_object(
        'id','north-player','side','north','class','defender','hp',2,'max_hp',2,
        'node_id',attack_target_node,'trophy_name','North Player','form','standard',
        'attack_bonus_stacks',0,'defense_bonus_stacks',0,'hit_bonus',0,'counter_bonus',0,
        'damage_bonus',0,'movement_bonus',0,'knockouts',0
      )
    )
  );
  result_value:=public.bf_trophy_wars_coop_bot_action(state_value);
  if jsonb_array_length(coalesce(result_value->'bot_attack_events','[]'::jsonb))<1 then
    raise exception 'Co-op bot attack was not recorded for spinner replay: %',result_value->'last_event';
  end if;

  -- A reachable power-up is deliberately selected as a bot movement goal on some turns.
  bot_piece:=jsonb_build_object(
    'id','powerup-hunter','side','north','class','defender','hp',2,'max_hp',2,
    'node_id',attack_source_node,'trophy_name','Power-up Hunter','form','standard',
    'attack_bonus_stacks',0,'defense_bonus_stacks',0,'hit_bonus',0,'counter_bonus',0,
    'damage_bonus',0,'movement_bonus',0,'knockouts',0
  );
  state_value:=board||jsonb_build_object(
    'active_side','north','turn_number',3,'moves_used',0,'attacks_used',0,'attack_used',false,
    'base_hp',jsonb_build_object('north',3,'south',3),
    'pieces',jsonb_build_array(
      bot_piece,
      jsonb_build_object(
        'id','distant-player','side','south','class','defender','hp',2,'max_hp',2,
        'node_id','r6c0','trophy_name','Distant Player','form','standard',
        'attack_bonus_stacks',0,'defense_bonus_stacks',0,'hit_bonus',0,'counter_bonus',0,
        'damage_bonus',0,'movement_bonus',0,'knockouts',0
      )
    )
  );
  select node.value->>'id' into powerup_node
  from jsonb_array_elements(coalesce(board->'nodes','[]'::jsonb)) node(value)
  where public.bf_trophy_wars_can_move(state_value,bot_piece,node.value->>'id')
  limit 1;
  if powerup_node is null then
    raise exception 'Test map does not provide a legal power-up destination.';
  end if;
  state_value:=state_value||jsonb_build_object(
    'powerups',jsonb_build_array(jsonb_build_object(
      'id','test-powerup','node_id',powerup_node,'type','hit_chance','collected_by',null
    ))
  );

  for attempt in 1..40 loop
    result_value:=public.bf_trophy_wars_bot_turn_without_forest_bear(state_value);
    if result_value->'powerups'->0->>'collected_by'='powerup-hunter' then
      collected:=true;
      exit;
    end if;
  end loop;
  if not collected then
    raise exception 'Bot never moved onto a reachable power-up in repeated movement decisions.';
  end if;

  raise notice 'PASS solo and co-op bot attacks expose spinner events; bots sometimes pursue power-ups.';
end
$test$;

rollback;
