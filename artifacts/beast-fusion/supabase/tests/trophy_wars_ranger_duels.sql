begin;

do $test$
declare
  match_state jsonb;
  result_state jsonb;
  event_value jsonb;
  attempt integer;
begin
  if public.bf_trophy_wars_node_distance('r0c0','r0c2',2)<>2 then
    raise exception 'The Ranger duel fixture must place the trophies exactly two spaces apart';
  end if;

  match_state:=jsonb_build_object(
    'pieces',jsonb_build_array(
      jsonb_build_object(
        'id','south-ranger','side','south','class','ranger','node_id','r0c0',
        'hp',3,'max_hp',3,'damage_bonus',0,'hit_bonus',0,'counter_bonus',0,'knockouts',0
      ),
      jsonb_build_object(
        'id','north-ranger','side','north','class','ranger','node_id','r0c2',
        'hp',3,'max_hp',3,'damage_bonus',0,'hit_bonus',0,'counter_bonus',0,'knockouts',0
      )
    ),
    'base_hp',jsonb_build_object('north',3,'south',3),
    'stats',jsonb_build_object('south',jsonb_build_object('knockouts',0,'base_hits',0)),
    'winner',null
  );

  result_state:=public.bf_trophy_wars_apply_attack_without_forest_bear(
    match_state,'south-ranger','north-ranger',null
  );
  event_value:=result_state->'last_event';

  if event_value->>'distance' is distinct from '2' then
    raise exception 'Expected the Ranger attack to resolve at distance two: %',event_value;
  end if;
  if coalesce(event_value->>'target_outcome','') not in ('hit','miss','protect','counter') then
    raise exception 'A Ranger two spaces away must receive a defensive spin: %',event_value;
  end if;
  if event_value->>'attacker_outcome'='hit'
    and event_value->>'target_outcome' not in ('protect','counter')
    and coalesce((event_value->>'target_damage')::integer,0)<1 then
    raise exception 'A successful unblocked hit must damage the defending Ranger: %',event_value;
  end if;
  if event_value->>'target_outcome'='hit'
    and event_value->>'attacker_outcome' not in ('protect','counter')
    and coalesce((event_value->>'attacker_damage')::integer,0)<1 then
    raise exception 'A successful defending Ranger hit must damage the attacking Ranger: %',event_value;
  end if;

  match_state:=jsonb_build_object(
    'pieces',jsonb_build_array(
      jsonb_build_object(
        'id','south-ranger','side','south','class','ranger','node_id','r0c0',
        'hp',3,'max_hp',3,'damage_bonus',0,'hit_bonus',0,'counter_bonus',0,'knockouts',0
      ),
      jsonb_build_object(
        'id','north-offenser','side','north','class','offenser','node_id','r0c2',
        'hp',3,'max_hp',3,'damage_bonus',0,'hit_bonus',0,'counter_bonus',0,'knockouts',0
      )
    ),
    'base_hp',jsonb_build_object('north',3,'south',3),
    'stats',jsonb_build_object('south',jsonb_build_object('knockouts',0,'base_hits',0)),
    'winner',null
  );

  for attempt in 1..100 loop
    result_state:=public.bf_trophy_wars_apply_attack_without_forest_bear(
      match_state,'south-ranger','north-offenser',null
    );
    event_value:=result_state->'last_event';
    if event_value->>'attacker_outcome'='hit' then
      if event_value->>'target_outcome' is not null then
        raise exception 'A non-Ranger two spaces away must not roll defense: %',event_value;
      end if;
      if coalesce((event_value->>'target_damage')::integer,0)<1 then
        raise exception 'A successful open Ranger hit at range two must damage its target: %',event_value;
      end if;
      if coalesce((
        select (piece->>'hp')::integer
        from jsonb_array_elements(result_state->'pieces') piece
        where piece->>'id'='north-offenser'
      ),3)<>2 then
        raise exception 'A successful open Ranger hit must reduce the target to two HP: %',result_state;
      end if;
      exit;
    end if;
    if attempt=100 then
      raise exception 'Could not obtain a successful Ranger hit for the range-two regression check.';
    end if;
  end loop;

  raise notice 'PASS: Ranger duels resolve reciprocally and open two-space Ranger hits deal damage';
end
$test$;

rollback;
