begin;

do $test$
declare
  piece jsonb:=jsonb_build_object(
    'class','all_rounder','form','standard','hit_bonus',0,'counter_bonus',0
  );
  odds jsonb;
  state_value jsonb;
  result_value jsonb;
  attacker jsonb;
  target jsonb;
begin
  odds:=public.bf_trophy_wars_spinner_odds(piece);
  if odds<>jsonb_build_object('hit',30,'miss',30,'protect',20,'counter',20) then
    raise exception 'Unexpected baseline spinner odds: %',odds;
  end if;

  odds:=public.bf_trophy_wars_spinner_odds(piece||jsonb_build_object('attack_momentum',true));
  if odds<>jsonb_build_object('hit',35,'miss',25,'protect',20,'counter',20) then
    raise exception 'A single attack did not shift 5%% from miss to hit: %',odds;
  end if;

  odds:=public.bf_trophy_wars_spinner_odds(piece||jsonb_build_object('defense_momentum',true));
  if odds<>jsonb_build_object('hit',25,'miss',30,'protect',25,'counter',20) then
    raise exception 'A single defense did not shift 5%% from hit to protect: %',odds;
  end if;

  odds:=public.bf_trophy_wars_spinner_odds(piece||jsonb_build_object(
    'attack_bonus_stacks',20,'defense_bonus_stacks',20
  ));
  if odds<>jsonb_build_object('hit',30,'miss',30,'protect',20,'counter',20) then
    raise exception 'Legacy accumulated action counters changed the spinner odds: %',odds;
  end if;

  odds:=public.bf_trophy_wars_spinner_odds(jsonb_build_object(
    'class','defender','form','standard','hit_bonus',0,'counter_bonus',0,
    'attack_bonus_stacks',20,'defense_bonus_stacks',20
  ));
  if odds<>jsonb_build_object('hit',20,'miss',50,'protect',20,'counter',10) then
    raise exception 'Legacy counters incorrectly changed a Tank''s base spinner odds: %',odds;
  end if;

  state_value:=jsonb_build_object(
    'pieces',jsonb_build_array(
      jsonb_build_object(
        'id','attacker','side','south','class','all_rounder','form','standard',
        'node_id','r0c0','hp',1,'max_hp',1,'damage_bonus',0,'movement_bonus',0,
        'hit_bonus',0,'counter_bonus',0,'knockouts',0
      ),
      jsonb_build_object(
        'id','target','side','north','class','defender','form','standard',
        'node_id','r0c1','hp',2,'max_hp',2,'damage_bonus',0,'movement_bonus',0,
        'hit_bonus',0,'counter_bonus',0,'knockouts',0
      )
    ),
    'base_hp',jsonb_build_object('north',3,'south',3),
    'stats',jsonb_build_object('north',jsonb_build_object('knockouts',0,'base_hits',0),
      'south',jsonb_build_object('knockouts',0,'base_hits',0))
  );
  result_value:=public.bf_trophy_wars_apply_attack(state_value,'attacker','target',null);
  select value into attacker from jsonb_array_elements(result_value->'pieces') value where value->>'id'='attacker';
  select value into target from jsonb_array_elements(result_value->'pieces') value where value->>'id'='target';
  if coalesce((attacker->>'attack_bonus_stacks')::integer,0)<>0 then
    raise exception 'Attack momentum persisted after the action: %',attacker;
  end if;
  if coalesce((target->>'defense_bonus_stacks')::integer,0)<>0 then
    raise exception 'Defense momentum persisted after the action: %',target;
  end if;
  if (public.bf_trophy_wars_class_rules('defender')->>'label')<>'Tank' then
    raise exception 'The stored defender class is not labeled Tank';
  end if;
end
$test$;

rollback;
