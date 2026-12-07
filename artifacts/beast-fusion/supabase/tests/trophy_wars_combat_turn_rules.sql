begin;

do $$
declare
  board jsonb:=public.bf_trophy_wars_map_art('ridgeback');
  state_value jsonb;
  result_value jsonb;
  match_id uuid:=gen_random_uuid();
  coop_match_id uuid:=gen_random_uuid();
  bot_match_id uuid:=gen_random_uuid();
  user_id uuid:=gen_random_uuid();
  teammate_id uuid:=gen_random_uuid();
  bot_user_id uuid:=gen_random_uuid();
  persisted_state jsonb;
  north_piece jsonb;
  south_piece jsonb;
  attack_count integer;
  victim_node text;
  victim_neighbors text[];
  same_side_victim_node text;
  same_side_neighbors text[];
  attack_from text;
  attack_to text;
  north_base_nodes text[];
  south_blockers jsonb;
  north_field_node text;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values
    (user_id,'trophy-rules-'||user_id||'@game.test',
      jsonb_build_object('username','TWQA'||left(user_id::text,8))),
    (teammate_id,'trophy-rules-teammate-'||teammate_id||'@game.test',
      jsonb_build_object('username','TWQB'||left(teammate_id::text,8))),
    (bot_user_id,'trophy-rules-bot-'||bot_user_id||'@game.test',
      jsonb_build_object('username','TWQC'||left(bot_user_id::text,8)));

  -- Bot concedes when it has two trophies left and the player has lost only one.
  state_value:=board||jsonb_build_object(
    'winner',null,
    'pieces',jsonb_build_array(
      jsonb_build_object('id','north-a','side','north','class','defender','node_id','r1c0','hp',1),
      jsonb_build_object('id','north-b','side','north','class','all_rounder','node_id','r1c2','hp',1),
      jsonb_build_object('id','south-a','side','south','class','defender','node_id','r5c0','hp',1),
      jsonb_build_object('id','south-b','side','south','class','all_rounder','node_id','r5c1','hp',1),
      jsonb_build_object('id','south-c','side','south','class','all_rounder','node_id','r5c2','hp',1),
      jsonb_build_object('id','south-d','side','south','class','all_rounder','node_id','r6c0','hp',1),
      jsonb_build_object('id','south-e','side','south','class','all_rounder','node_id','r6c2','hp',1)
    )
  );
  result_value:=public.bf_trophy_wars_bot_turn_without_forest_bear(state_value);
  if result_value->>'winner'<>'south' or result_value->'last_event'->>'kind'<>'bot_forfeit' then
    raise exception 'A bot with two trophies should forfeit when the player has lost only one';
  end if;

  -- A surround requires neighboring enemies on opposite rows, and still ignores remaining HP.
  select candidate.node_id,
    array[
      (array_agg(distinct candidate.neighbor_id order by candidate.neighbor_id)
        filter (where candidate.neighbor_row<candidate.victim_row))[1],
      (array_agg(distinct candidate.neighbor_id order by candidate.neighbor_id)
        filter (where candidate.neighbor_row>candidate.victim_row))[1]
    ]
  into victim_node,victim_neighbors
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
  if victim_node is null or victim_neighbors[1] is null or victim_neighbors[2] is null then
    raise exception 'The selected map must have a landing spot with neighboring paths in opposite rows';
  end if;
  state_value:=board||jsonb_build_object(
    'winner',null,
    'last_event',jsonb_build_object('kind','move','piece_id','south-mover'),
    'stats',jsonb_build_object(
      'north',jsonb_build_object('knockouts',0,'base_hits',0),
      'south',jsonb_build_object('knockouts',0,'base_hits',0)
    ),
    'pieces',jsonb_build_array(
      jsonb_build_object('id','south-victim','side','south','class','defender','node_id',victim_node,'hp',2,'hit_bonus',0),
      jsonb_build_object('id','north-first','side','north','class','all_rounder','node_id',victim_neighbors[1],'hp',1,'hit_bonus',0),
      jsonb_build_object('id','north-second','side','north','class','all_rounder','node_id',victim_neighbors[2],'hp',1,'hit_bonus',0)
    )
  );
  result_value:=public.bf_trophy_wars_resolve_surrounds(state_value);
  if coalesce((result_value->'pieces'->0->>'hp')::integer,-1)<>0
    or result_value->'pieces'->0->'node_id' is distinct from 'null'::jsonb then
    raise exception 'A surrounded Defender must be knocked out immediately: %',result_value;
  end if;
  if coalesce((result_value->'pieces'->1->>'knockouts')::integer,0)<>1
    or coalesce((result_value->'pieces'->1->>'hit_bonus')::integer,0)<>10
    or coalesce((result_value->'stats'->'north'->>'knockouts')::integer,0)<>1 then
    raise exception 'Surround knockouts must count for the killer and grant +10 hit chance';
  end if;
  if result_value->'last_event'->>'message' not like '%surrounded and knocked out%' then
    raise exception 'The board event should explain the surround knockout';
  end if;

  -- Leapers cannot be knocked out by a surround.
  state_value:=board||jsonb_build_object(
    'winner',null,
    'last_event',jsonb_build_object('kind','move','piece_id','south-leaper'),
    'pieces',jsonb_build_array(
      jsonb_build_object('id','south-leaper','side','south','class','leaper','node_id',victim_node,'hp',1),
      jsonb_build_object('id','north-first','side','north','class','all_rounder','node_id',victim_neighbors[1],'hp',1),
      jsonb_build_object('id','north-second','side','north','class','all_rounder','node_id',victim_neighbors[2],'hp',1)
    )
  );
  result_value:=public.bf_trophy_wars_resolve_surrounds(state_value);
  if coalesce((result_value->'pieces'->0->>'hp')::integer,-1)<>1
    or result_value->'pieces'->0->>'node_id'<>victim_node
    or coalesce(jsonb_array_length(result_value->'last_event'->'surrounded_knockouts'),0)<>0 then
    raise exception 'A Leaper must survive a surround knockout: %',result_value;
  end if;

  -- Two enemies approaching from the same side do not surround a trophy.
  select candidate.node_id,array_agg(distinct candidate.neighbor_id order by candidate.neighbor_id)
  into same_side_victim_node,same_side_neighbors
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
    where (neighbor.value->>'row')::integer<(victim.value->>'row')::integer
      and not exists (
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
  having count(distinct candidate.neighbor_id)>=2
  order by candidate.node_id
  limit 1;
  if same_side_victim_node is null or cardinality(same_side_neighbors)<2 then
    raise exception 'The selected map must provide two same-side neighboring paths for the rule check';
  end if;
  state_value:=board||jsonb_build_object(
    'winner',null,
    'last_event',jsonb_build_object('kind','move'),
    'pieces',jsonb_build_array(
      jsonb_build_object('id','same-side-victim','side','south','class','defender','node_id',same_side_victim_node,'hp',2),
      jsonb_build_object('id','same-side-first','side','north','class','all_rounder','node_id',same_side_neighbors[1],'hp',1),
      jsonb_build_object('id','same-side-second','side','north','class','all_rounder','node_id',same_side_neighbors[2],'hp',1)
    )
  );
  result_value:=public.bf_trophy_wars_resolve_surrounds(state_value);
  if coalesce((result_value->'pieces'->0->>'hp')::integer,-1)<>2
    or coalesce(jsonb_array_length(result_value->'last_event'->'surrounded_knockouts'),0)<>0 then
    raise exception 'Two enemies in front of a trophy must not cause a surround knockout';
  end if;

  -- A remaining reserve loses only when enemies occupy every home spot and no living teammate remains on the field.
  select array_agg(spawn.value order by spawn.ordinality)
  into north_base_nodes
  from jsonb_array_elements_text(board->'base_nodes'->'north') with ordinality as spawn(value,ordinality);
  select coalesce(jsonb_agg(jsonb_build_object(
      'id','south-blocker-'||blocker.ordinality,
      'side','south',
      'class','all_rounder',
      'node_id',blocker.node_id,
      'hp',1
    ) order by blocker.ordinality),'[]'::jsonb)
  into south_blockers
  from unnest(north_base_nodes) with ordinality as blocker(node_id,ordinality);

  select node.value->>'id'
  into north_field_node
  from jsonb_array_elements(board->'nodes') node(value)
  where not exists(
    select 1 from jsonb_array_elements_text(board->'base_nodes'->'north') home_node(value)
    where home_node.value=node.value->>'id'
  )
    and not exists(
      select 1 from jsonb_array_elements_text(board->'base_nodes'->'south') home_node(value)
      where home_node.value=node.value->>'id'
    )
    and (
      select count(*)
      from jsonb_array_elements(south_blockers) blocker(value)
      where public.bf_trophy_wars_node_distance(
        node.value->>'id',blocker.value->>'node_id',2
      )=1
    )<2
  order by (node.value->>'row')::integer,(node.value->>'column')::integer
  limit 1;

  state_value:=board||jsonb_build_object(
    'active_side','south',
    'pieces',jsonb_build_array(
      jsonb_build_object('id','north-reserve','side','north','class','defender','node_id',null,'hp',1),
      jsonb_build_object('id','north-defeated','side','north','class','all_rounder','node_id',north_field_node,'hp',0)
    )||south_blockers,
    'last_event',jsonb_build_object('kind','move','piece_id','south-blocker-1'),
    'winner',null
  );
  result_value:=public.bf_trophy_wars_resolve_board_rules(state_value);
  if result_value->>'winner'<>'south'
    or result_value->'last_event'->>'kind'<>'deployment_blocked'
    or result_value->'last_event'->>'message' not like '%every North deployment spot%' then
    raise exception 'A player with reserve trophies must lose when enemies fill every home deployment spot';
  end if;

  state_value:=board||jsonb_build_object(
    'active_side','south',
    'pieces',jsonb_build_array(
      jsonb_build_object('id','north-reserve-with-troops','side','north','class','defender','node_id',null,'hp',1),
      jsonb_build_object('id','north-fielded-survivor','side','north','class','all_rounder','node_id',north_field_node,'hp',1)
    )||south_blockers,
    'last_event',jsonb_build_object('kind','move','piece_id','south-blocker-1'),
    'winner',null
  );
  result_value:=public.bf_trophy_wars_resolve_board_rules(state_value);
  if result_value->>'winner' is not null then
    raise exception 'A living fielded trophy must keep its team in the match despite a blocked home row';
  end if;

  state_value:=board||jsonb_build_object(
    'active_side','south',
    'pieces',jsonb_build_array(
      jsonb_build_object('id','north-reserve','side','north','class','defender','node_id',null,'hp',1)
    )||(
      select coalesce(jsonb_agg(jsonb_build_object(
        'id','south-open-test-'||blocker.ordinality,
        'side','south',
        'class','all_rounder',
        'node_id',blocker.node_id,
        'hp',1
      ) order by blocker.ordinality),'[]'::jsonb)
      from unnest(north_base_nodes) with ordinality as blocker(node_id,ordinality)
      where blocker.ordinality<cardinality(north_base_nodes)
    ),
    'winner',null
  );
  result_value:=public.bf_trophy_wars_resolve_board_rules(state_value);
  if result_value->>'winner' is not null then
    raise exception 'An open home deployment spot must prevent the automatic loss';
  end if;

  state_value:=board||jsonb_build_object('pieces',south_blockers,'winner',null);
  result_value:=public.bf_trophy_wars_resolve_board_rules(state_value);
  if result_value->>'winner' is not null then
    raise exception 'A full enemy row should not cause a loss when the player has no reserve trophies';
  end if;

  -- Being attacked by an Exploder no longer triggers an explosion.
  select edge.value->>0,edge.value->>1
  into attack_from,attack_to
  from jsonb_array_elements(board->'edges') edge(value)
  where public.bf_trophy_wars_node_distance(edge.value->>0,edge.value->>1,2)=1
    and not exists (
      select 1 from jsonb_array_elements_text(board->'base_nodes'->'north') base_node
      where base_node.value in (edge.value->>0,edge.value->>1)
    )
    and not exists (
      select 1 from jsonb_array_elements_text(board->'base_nodes'->'south') base_node
      where base_node.value in (edge.value->>0,edge.value->>1)
    )
  order by edge.value->>0,edge.value->>1
  limit 1;
  if attack_from is null or attack_to is null then
    raise exception 'The selected map must have at least one adjacent Trophy Wars path';
  end if;
  state_value:=board||jsonb_build_object(
    'winner',null,
    'base_hp',jsonb_build_object('north',3,'south',3),
    'stats',jsonb_build_object(
      'north',jsonb_build_object('knockouts',0,'base_hits',0),
      'south',jsonb_build_object('knockouts',0,'base_hits',0)
    ),
    'pieces',jsonb_build_array(
      jsonb_build_object('id','regular-attacker','side','south','class','all_rounder','node_id',attack_from,'hp',10,'hit_bonus',0),
      jsonb_build_object('id','exploder-target','side','north','class','exploder','node_id',attack_to,'hp',10,'hit_bonus',0)
    )
  );
  result_value:=public.bf_trophy_wars_apply_attack_without_forest_bear(
    state_value,'regular-attacker','exploder-target',null
  );
  if result_value->'last_event'->>'attacker_outcome'='explosion'
    or result_value->'last_event'->>'target_outcome'<>'miss'
    or coalesce((result_value->'last_event'->>'attacker_damage')::integer,0)<>0 then
    raise exception 'An Exploder must not explode merely because it was attacked';
  end if;

  -- An Exploder's own attack remains an immediate mutual knockout.
  state_value:=board||jsonb_build_object(
    'winner',null,
    'base_hp',jsonb_build_object('north',3,'south',3),
    'stats',jsonb_build_object(
      'north',jsonb_build_object('knockouts',0,'base_hits',0),
      'south',jsonb_build_object('knockouts',0,'base_hits',0)
    ),
    'pieces',jsonb_build_array(
      jsonb_build_object('id','exploder-attacker','side','south','class','exploder','node_id',attack_from,'hp',1,'hit_bonus',0),
      jsonb_build_object('id','regular-target','side','north','class','all_rounder','node_id',attack_to,'hp',1,'hit_bonus',0)
    )
  );
  result_value:=public.bf_trophy_wars_apply_attack_without_forest_bear(
    state_value,'exploder-attacker','regular-target',null
  );
  if result_value->'last_event'->>'attacker_outcome'<>'explosion'
    or coalesce((result_value->'pieces'->0->>'hp')::integer,-1)<>0
    or coalesce((result_value->'pieces'->1->>'hp')::integer,-1)<>0 then
    raise exception 'An Exploder attack must knock out both adjacent trophies';
  end if;

  -- Two attacks are tracked separately for solo turns; legacy attack_used remains supported.
  south_piece:=jsonb_build_object(
    'id','south-attacker','side','south','owner_user_id',user_id::text,
    'trophy_id',gen_random_uuid()::text,'trophy_name','South Attacker',
    'form','standard','class','all_rounder','node_id','r3c0','hp',50,'max_hp',50,
    'damage_bonus',0,'movement_bonus',0,'hit_bonus',0,'counter_bonus',0,'knockouts',0
  );
  north_piece:=jsonb_build_object(
    'id','north-target','side','north','trophy_id',gen_random_uuid()::text,
    'trophy_name','North Target','form','standard','class','all_rounder',
    'node_id','r3c1','hp',50,'max_hp',50,'damage_bonus',0,'movement_bonus',0,
    'hit_bonus',0,'counter_bonus',0,'knockouts',0
  );
  state_value:=board||jsonb_build_object(
    'winner',null,'active_side','south','turn_number',1,'moves_used',0,
    'attacks_used',0,'attack_used',false,
    'turn_expires_at',clock_timestamp()+interval '1 minute',
    'base_hp',jsonb_build_object('north',3,'south',3),
    'stats',jsonb_build_object(
      'north',jsonb_build_object('knockouts',0,'base_hits',0),
      'south',jsonb_build_object('knockouts',0,'base_hits',0)
    ),
    'pieces',jsonb_build_array(
      south_piece||jsonb_build_object('node_id',attack_from),
      north_piece||jsonb_build_object('node_id',attack_to)
    )
  );
  insert into public.bf_trophy_wars_matches(id,user_id,request_id,state)
    values(match_id,user_id,gen_random_uuid(),state_value);
  perform set_config('request.jwt.claim.sub',user_id::text,true);
  result_value:=public.bf_trophy_wars_action(
    match_id,gen_random_uuid(),'attack',
    jsonb_build_object('piece_id','south-attacker','target_id','north-target','attacker_ids',jsonb_build_array('south-attacker'))
  );
  if (result_value->'state'->>'attacks_used')::integer<>1
    or coalesce((result_value->'state'->>'attack_used')::boolean,true)
    or result_value->'state'->>'active_side'<>'south' then
    raise exception 'The first Trophy Wars attack should leave one more attack available';
  end if;
  result_value:=public.bf_trophy_wars_action(
    match_id,gen_random_uuid(),'attack',
    jsonb_build_object('piece_id','south-attacker','target_id','north-target','attacker_ids',jsonb_build_array('south-attacker'))
  );
  if (result_value->'state'->>'attacks_used')::integer<>2
    or not coalesce((result_value->'state'->>'attack_used')::boolean,false)
    or result_value->'state'->>'active_side'<>'south' then
    raise exception 'The second Trophy Wars attack should exhaust only the attack allowance';
  end if;
  -- Co-op teams also receive two attacks per turn.
  south_piece:=jsonb_set(south_piece,'{owner_user_id}',to_jsonb(teammate_id::text),true);
  state_value:=board||jsonb_build_object(
    'winner',null,'active_side','south','co_op_status','playing',
    'turn_number',1,'moves_used',0,'attacks_used',0,'attack_used',false,
    'turn_expires_at',clock_timestamp()+interval '1 minute',
    'co_op_moves',jsonb_build_object(teammate_id::text,0,user_id::text,0),
    'player_stats',jsonb_build_object(
      teammate_id::text,jsonb_build_object('knockouts',0,'base_hits',0),
      user_id::text,jsonb_build_object('knockouts',0,'base_hits',0)
    ),
    'base_hp',jsonb_build_object('north',3,'south',3),
    'stats',jsonb_build_object(
      'north',jsonb_build_object('knockouts',0,'base_hits',0),
      'south',jsonb_build_object('knockouts',0,'base_hits',0)
    ),
    'pieces',jsonb_build_array(
      south_piece||jsonb_build_object('node_id',attack_from),
      north_piece||jsonb_build_object('node_id',attack_to)
    )
  );
  insert into public.bf_trophy_wars_matches(id,user_id,request_id,state,co_op_status,co_op_user_id)
    values(coop_match_id,teammate_id,gen_random_uuid(),state_value,'playing',user_id);
  perform set_config('request.jwt.claim.sub',teammate_id::text,true);
  attack_count:=0;
  while attack_count<2 loop
    result_value:=public.bf_trophy_wars_coop_action(
      coop_match_id,gen_random_uuid(),'attack',
      jsonb_build_object('piece_id','south-attacker','target_id','north-target','attacker_ids',jsonb_build_array('south-attacker'))
    );
    if (result_value->'state'->>'attacks_used')::integer<>attack_count+1
      or (attack_count=0 and coalesce((result_value->'state'->>'attack_used')::boolean,true))
      or (attack_count=1 and not coalesce((result_value->'state'->>'attack_used')::boolean,false)) then
      raise exception 'Co-op attack % did not update the shared team attack counter',attack_count+1;
    end if;
    attack_count:=attack_count+1;
  end loop;

  -- The bot fight result is returned once for animation, but not persisted in match state.
  state_value:=board||jsonb_build_object(
    'winner',null,'active_side','south','turn_number',1,'moves_used',0,
    'attacks_used',0,'attack_used',false,
    'turn_expires_at',clock_timestamp()+interval '1 minute',
    'base_hp',jsonb_build_object('north',3,'south',3),
    'stats',jsonb_build_object(
      'north',jsonb_build_object('knockouts',0,'base_hits',0),
      'south',jsonb_build_object('knockouts',0,'base_hits',0)
    ),
    'pieces',jsonb_build_array(
      jsonb_build_object(
        'id','north-bot-attacker','side','north','trophy_id',gen_random_uuid()::text,
        'trophy_name','North Bot','class','all_rounder','form','standard',
        'node_id',attack_from,'hp',50,'max_hp',50,'damage_bonus',0,'movement_bonus',0,
        'hit_bonus',0,'counter_bonus',0,'knockouts',0
      ),
      jsonb_build_object(
        'id','south-human-target','side','south','owner_user_id',bot_user_id::text,
        'trophy_id',gen_random_uuid()::text,'trophy_name','South Human',
        'class','all_rounder','form','standard','node_id',attack_to,'hp',50,'max_hp',50,
        'damage_bonus',0,'movement_bonus',0,'hit_bonus',0,'counter_bonus',0,'knockouts',0
      )
    )
  );
  insert into public.bf_trophy_wars_matches(id,user_id,request_id,state)
    values(bot_match_id,bot_user_id,gen_random_uuid(),state_value);
  perform set_config('request.jwt.claim.sub',bot_user_id::text,true);
  result_value:=public.bf_trophy_wars_action(
    bot_match_id,gen_random_uuid(),'end_turn','{}'::jsonb
  );
  if jsonb_array_length(coalesce(result_value->'state'->'bot_attack_events','[]'::jsonb))<1 then
    raise exception 'The bot attack should be returned for its spinner replay.';
  end if;
  select state into persisted_state
    from public.bf_trophy_wars_matches where id=bot_match_id;
  if persisted_state ? 'bot_attack_events' then
    raise exception 'Transient bot attack events must not remain in saved match state.';
  end if;

  raise notice 'PASS Trophy Wars forfeits, opposite-row surrounds, Leaper immunity, deployment-block losses, Exploder rules, and two-attack turns.';
end
$$;

rollback;
