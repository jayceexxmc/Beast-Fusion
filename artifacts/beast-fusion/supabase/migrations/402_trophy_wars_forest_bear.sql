begin;

alter table public.bf_trophy_wars_map_layouts
  add column if not exists realm text not null default 'forest';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.bf_trophy_wars_map_layouts'::regclass
      and conname='bf_trophy_wars_map_layouts_realm_check'
  ) then
    alter table public.bf_trophy_wars_map_layouts
      add constraint bf_trophy_wars_map_layouts_realm_check
      check (realm in ('forest','desert','ice','sky','sea','island','earth'));
  end if;
end
$$;

create or replace function public.bf_trophy_wars_record_forest_bear_event(p_state jsonb,p_event jsonb)
returns jsonb language plpgsql volatile set search_path=public,pg_temp as $$
declare
  event_value jsonb:=p_event||jsonb_build_object('id',gen_random_uuid()::text);
  event_log jsonb:=coalesce(p_state->'forest_bear_events','[]'::jsonb);
begin
  if jsonb_typeof(event_log)<>'array' then event_log:='[]'::jsonb; end if;
  event_log:=event_log||jsonb_build_array(event_value);
  if jsonb_array_length(event_log)>50 then
    select coalesce(jsonb_agg(entry order by ordinality),'[]'::jsonb)
      into event_log
      from jsonb_array_elements(event_log) with ordinality as entries(entry,ordinality)
      where ordinality>jsonb_array_length(event_log)-50;
  end if;
  return p_state||jsonb_build_object('forest_bear_events',event_log,'last_event',event_value);
end
$$;

create or replace function public.bf_trophy_wars_forest_bear_turn(p_state jsonb)
returns jsonb language plpgsql volatile set search_path=public,pg_temp as $$
declare
  state_value jsonb:=p_state;
  bear_value jsonb;
  target_piece jsonb;
  target_id text;
  target_node text;
  bear_node text;
  next_node text;
  map_realm text;
  spawn_turn integer;
  current_turn integer:=coalesce((p_state->>'turn_number')::integer,1);
  bear_trophy_id uuid;
  bear_name text:='Grizzly Bear';
  bear_image_path text;
  distance integer;
  outcome text;
  target_damage integer:=0;
  target_hp integer;
  pieces_next jsonb;
  winner text;
  event_value jsonb;
begin
  if state_value->>'winner' is not null or state_value->>'map_id' is null then
    return state_value;
  end if;

  select realm into map_realm
  from public.bf_trophy_wars_map_layouts
  where map_id=state_value->>'map_id';
  if not found or map_realm<>'forest' then
    return state_value;
  end if;

  spawn_turn:=nullif(state_value->>'forest_bear_spawn_turn','')::integer;
  if spawn_turn is null then
    if current_turn>10 then
      return state_value||jsonb_build_object('forest_bear_spawn_turn',-1);
    end if;
    spawn_turn:=2+floor(random()*9)::integer;
    state_value:=state_value||jsonb_build_object('forest_bear_spawn_turn',spawn_turn);
  end if;
  if spawn_turn<2 or spawn_turn>10 then return state_value; end if;

  bear_value:=state_value->'forest_bear';
  if bear_value is null or bear_value='null'::jsonb then
    if current_turn<spawn_turn then return state_value; end if;

    select id,name,image_path into bear_trophy_id,bear_name,bear_image_path
    from public.bf_trophy_catalog
    where lower(name)='grizzly bear' and active and is_public
    order by id
    limit 1;

    select node.value->>'id' into next_node
    from jsonb_array_elements(coalesce(state_value->'nodes','[]'::jsonb)) node(value)
    where not exists (
      select 1 from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) piece(value)
      where piece.value->>'node_id'=node.value->>'id'
        and coalesce((piece.value->>'hp')::integer,0)>0
    )
    and not exists (
      select 1 from jsonb_array_elements_text(
        coalesce(state_value->'base_nodes'->'north','[]'::jsonb)
      ) base_node where base_node.value=node.value->>'id'
    )
    and not exists (
      select 1 from jsonb_array_elements_text(
        coalesce(state_value->'base_nodes'->'south','[]'::jsonb)
      ) base_node where base_node.value=node.value->>'id'
    )
    and not exists (
      select 1 from jsonb_array_elements(coalesce(state_value->'powerups','[]'::jsonb)) powerup(value)
      where powerup.value->>'node_id'=node.value->>'id'
        and powerup.value->>'collected_by' is null
    )
    order by random()
    limit 1;
    if next_node is null then return state_value; end if;

    bear_value:=jsonb_build_object(
      'id','forest_bear','trophy_id',bear_trophy_id,'trophy_name',coalesce(bear_name,'Grizzly Bear'),
      'image_path',bear_image_path,'node_id',next_node,'hp',1,'max_hp',1,'active',true,
      'spinner',jsonb_build_object('hit',40,'miss',60,'protect',0,'counter',0)
    );
    state_value:=state_value||jsonb_build_object('forest_bear',bear_value);
    event_value:=jsonb_build_object('kind','forest_bear_spawn','node_id',next_node,
      'turn_number',current_turn,'message','A Grizzly Bear entered the Forest Realm.');
    return public.bf_trophy_wars_record_forest_bear_event(state_value,event_value);
  end if;

  if not coalesce((bear_value->>'active')::boolean,false)
    or coalesce((bear_value->>'hp')::integer,0)<=0
    or bear_value->>'node_id' is null then
    return state_value;
  end if;
  bear_node:=bear_value->>'node_id';

  select piece.value,piece.value->>'id',piece.value->>'node_id'
    into target_piece,target_id,target_node
  from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) piece(value)
  where coalesce((piece.value->>'hp')::integer,0)>0
    and piece.value->>'node_id' is not null
  order by public.bf_trophy_wars_node_distance(
    bear_node,piece.value->>'node_id',80
  ) nulls last,random()
  limit 1;
  if target_piece is null or target_node is null then return state_value; end if;

  distance:=public.bf_trophy_wars_node_distance(bear_node,target_node,80);
  if distance is null then return state_value; end if;
  if distance>1 then
    select candidate.node_id into next_node
    from jsonb_array_elements(coalesce(state_value->'edges','[]'::jsonb)) edge(value)
    cross join lateral (
      select case when edge.value->>0=bear_node then edge.value->>1 else edge.value->>0 end as node_id
    ) candidate
    where (edge.value->>0=bear_node or edge.value->>1=bear_node)
      and not exists (
        select 1 from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) piece(value)
        where piece.value->>'node_id'=candidate.node_id
          and coalesce((piece.value->>'hp')::integer,0)>0
      )
      and not exists (
        select 1 from jsonb_array_elements_text(
          coalesce(state_value->'base_nodes'->'north','[]'::jsonb)
        ) base_node where base_node.value=candidate.node_id
      )
      and not exists (
        select 1 from jsonb_array_elements_text(
          coalesce(state_value->'base_nodes'->'south','[]'::jsonb)
        ) base_node where base_node.value=candidate.node_id
      )
      and public.bf_trophy_wars_node_distance(candidate.node_id,target_node,80)<distance
    order by public.bf_trophy_wars_node_distance(candidate.node_id,target_node,80),random()
    limit 1;
    if next_node is not null then
      bear_value:=bear_value||jsonb_build_object('node_id',next_node);
      state_value:=state_value||jsonb_build_object('forest_bear',bear_value);
      event_value:=jsonb_build_object('kind','forest_bear_move','from_node_id',bear_node,
        'to_node_id',next_node,'target_id',target_id,'turn_number',current_turn);
      state_value:=public.bf_trophy_wars_record_forest_bear_event(state_value,event_value);
      bear_node:=next_node;
    end if;
  end if;

  distance:=public.bf_trophy_wars_node_distance(bear_node,target_node,80);
  if distance is null or distance>1 then return state_value; end if;

  outcome:=case when random()<0.4 then 'hit' else 'miss' end;
  if outcome='hit' then target_damage:=1; end if;
  target_hp:=greatest(0,coalesce((target_piece->>'hp')::integer,1)-target_damage);
  select coalesce(jsonb_agg(
    case when piece.value->>'id'=target_id then
      piece.value||jsonb_build_object(
        'hp',target_hp,
        'node_id',case when target_hp=0 then null else piece.value->'node_id' end
      )
    else piece.value end order by piece.ordinality
  ),'[]'::jsonb)
  into pieces_next
  from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb))
    with ordinality as piece(value,ordinality);

  if not exists(select 1 from jsonb_array_elements(pieces_next) piece(value)
      where piece.value->>'side'='north' and coalesce((piece.value->>'hp')::integer,0)>0) then
    winner:='south';
  elsif not exists(select 1 from jsonb_array_elements(pieces_next) piece(value)
      where piece.value->>'side'='south' and coalesce((piece.value->>'hp')::integer,0)>0) then
    winner:='north';
  else
    winner:=null;
  end if;
  state_value:=state_value||jsonb_build_object('pieces',pieces_next,'winner',winner);
  event_value:=jsonb_build_object(
    'kind','forest_bear_attack','attacker_id','forest_bear','target_id',target_id,
    'attacker_outcome',outcome,'outcome',outcome,'target_outcome',null,
    'attacker_damage',0,'target_damage',target_damage,'damage',target_damage,
    'target_knocked_out',target_hp=0,'target_name',target_piece->>'trophy_name',
    'turn_number',current_turn
  );
  return public.bf_trophy_wars_record_forest_bear_event(state_value,event_value);
end
$$;

do $$
begin
  if to_regprocedure('public.bf_trophy_wars_can_move_without_forest_bear(jsonb,jsonb,text)') is null then
    alter function public.bf_trophy_wars_can_move(jsonb,jsonb,text)
      rename to bf_trophy_wars_can_move_without_forest_bear;
  end if;
  if to_regprocedure('public.bf_trophy_wars_apply_attack_without_forest_bear(jsonb,text,text,text)') is null then
    alter function public.bf_trophy_wars_apply_attack(jsonb,text,text,text)
      rename to bf_trophy_wars_apply_attack_without_forest_bear;
  end if;
  if to_regprocedure('public.bf_trophy_wars_apply_team_attack_without_forest_bear(jsonb,text[],text)') is null then
    alter function public.bf_trophy_wars_apply_team_attack(jsonb,text[],text)
      rename to bf_trophy_wars_apply_team_attack_without_forest_bear;
  end if;
  if to_regprocedure('public.bf_trophy_wars_bot_turn_without_forest_bear(jsonb)') is null then
    alter function public.bf_trophy_wars_bot_turn(jsonb)
      rename to bf_trophy_wars_bot_turn_without_forest_bear;
  end if;
end
$$;

create or replace function public.bf_trophy_wars_can_move(p_state jsonb,p_piece jsonb,p_target text)
returns boolean language plpgsql immutable set search_path=public,pg_temp as $$
begin
  if coalesce((p_state->'forest_bear'->>'active')::boolean,false)
    and p_target=p_state->'forest_bear'->>'node_id' then
    return false;
  end if;
  return public.bf_trophy_wars_can_move_without_forest_bear(p_state,p_piece,p_target);
end
$$;

create or replace function public.bf_trophy_wars_apply_attack(
  p_state jsonb,p_attacker_id text,p_target_id text,p_base_side text default null
)
returns jsonb language plpgsql volatile set search_path=public,pg_temp as $$
declare
  attacker jsonb;
  bear jsonb;
  attacker_side text;
  attacker_outcome text;
  distance integer;
  attacker_damage integer:=0;
  bear_damage integer:=0;
  attacker_hp integer;
  bear_hp integer;
  attacker_ko boolean:=false;
  bear_ko boolean:=false;
  piece_list jsonb;
  winner text;
  event_value jsonb;
begin
  if p_base_side is not null or p_target_id is distinct from 'forest_bear' then
    return public.bf_trophy_wars_apply_attack_without_forest_bear(
      p_state,p_attacker_id,p_target_id,p_base_side
    );
  end if;

  select value into attacker
  from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) value
  where value->>'id'=p_attacker_id and coalesce((value->>'hp')::integer,0)>0;
  if attacker is null then raise exception 'Choose a trophy that is still in the battle'; end if;
  bear:=p_state->'forest_bear';
  if bear is null or bear='null'::jsonb
    or not coalesce((bear->>'active')::boolean,false)
    or coalesce((bear->>'hp')::integer,0)<=0 then
    raise exception 'The Grizzly Bear is no longer in the field';
  end if;
  attacker_side:=attacker->>'side';
  distance:=public.bf_trophy_wars_node_distance(attacker->>'node_id',bear->>'node_id',80);
  if distance is null or distance>(case when attacker->>'class'='ranger' then 2 else 1 end) then
    raise exception 'That trophy is out of attack range';
  end if;
  if distance=1 and attacker->>'class'='exploder' then
    attacker_damage:=1;
    bear_damage:=1;
    attacker_outcome:='explosion';
  else
    attacker_outcome:=public.bf_trophy_wars_roll(attacker);
    if attacker_outcome='hit' then bear_damage:=1; end if;
  end if;

  attacker_hp:=greatest(0,(attacker->>'hp')::integer-attacker_damage);
  bear_hp:=greatest(0,(bear->>'hp')::integer-bear_damage);
  attacker_ko:=attacker_hp=0 and attacker_damage>0;
  bear_ko:=bear_hp=0 and bear_damage>0;
  select coalesce(jsonb_agg(
    case when piece.value->>'id'=p_attacker_id then
      piece.value||jsonb_build_object(
        'hp',attacker_hp,
        'node_id',case when attacker_ko then null else piece.value->'node_id' end,
        'hit_bonus',case when bear_ko
          then least(20,coalesce((piece.value->>'hit_bonus')::integer,0)+10)
          else coalesce((piece.value->>'hit_bonus')::integer,0) end
      )
    else piece.value end order by piece.ordinality
  ),'[]'::jsonb)
  into piece_list
  from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb))
    with ordinality as piece(value,ordinality);

  if not exists(select 1 from jsonb_array_elements(piece_list) piece(value)
      where piece.value->>'side'='north' and coalesce((piece.value->>'hp')::integer,0)>0) then
    winner:='south';
  elsif not exists(select 1 from jsonb_array_elements(piece_list) piece(value)
      where piece.value->>'side'='south' and coalesce((piece.value->>'hp')::integer,0)>0) then
    winner:='north';
  else
    winner:=null;
  end if;
  bear:=bear||jsonb_build_object('hp',bear_hp,'active',not bear_ko,
    'node_id',case when bear_ko then null else bear->'node_id' end);
  event_value:=jsonb_build_object(
    'kind','trophy_attacks_forest_bear','attacker_id',p_attacker_id,'target_id','forest_bear',
    'attacker_outcome',attacker_outcome,'target_outcome',null,
    'attacker_damage',attacker_damage,'target_damage',bear_damage,'damage',bear_damage,
    'attacker_knocked_out',attacker_ko,'target_knocked_out',bear_ko,
    'grizzly_killed',bear_ko,'hit_bonus_awarded',bear_ko
  );
  return p_state||jsonb_build_object(
    'pieces',piece_list,'forest_bear',bear,'winner',winner,'last_event',event_value
  );
end
$$;

create or replace function public.bf_trophy_wars_apply_team_attack(
  p_state jsonb,p_attacker_ids text[],p_target_id text
)
returns jsonb language plpgsql volatile set search_path=public,pg_temp as $$
declare
  state_value jsonb:=p_state;
  piece_id text;
  piece jsonb;
  attacker_side text;
  attacker_count integer:=coalesce(cardinality(p_attacker_ids),0);
begin
  if p_target_id is distinct from 'forest_bear' then
    return public.bf_trophy_wars_apply_team_attack_without_forest_bear(
      p_state,p_attacker_ids,p_target_id
    );
  end if;
  if attacker_count<1 or attacker_count>2 then raise exception 'Choose one or two trophies to attack'; end if;
  if attacker_count<>(select count(distinct chosen_id) from unnest(p_attacker_ids) as choices(chosen_id)) then
    raise exception 'Choose two different attackers';
  end if;
  foreach piece_id in array p_attacker_ids loop
    select value into piece
    from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) value
    where value->>'id'=piece_id and coalesce((value->>'hp')::integer,0)>0;
    if piece is null then raise exception 'Choose active trophies from the same team'; end if;
    if attacker_side is null then attacker_side:=piece->>'side'; end if;
    if piece->>'side'<>attacker_side then raise exception 'Choose active trophies from the same team'; end if;
    if coalesce((state_value->'forest_bear'->>'active')::boolean,false) then
      state_value:=public.bf_trophy_wars_apply_attack(state_value,piece_id,'forest_bear',null);
    else
      exit;
    end if;
    if state_value->>'winner' is not null then exit; end if;
  end loop;
  return state_value;
end
$$;

create or replace function public.bf_trophy_wars_bot_turn(p_state jsonb)
returns jsonb language plpgsql volatile set search_path=public,pg_temp as $$
declare state_value jsonb;
begin
  state_value:=public.bf_trophy_wars_forest_bear_turn(p_state);
  if state_value->>'winner' is not null then return state_value; end if;

  state_value:=public.bf_trophy_wars_bot_turn_without_forest_bear(state_value);
  if state_value->>'winner' is null then
    state_value:=jsonb_set(state_value,'{turn_expires_at}',
      to_jsonb(clock_timestamp()+interval '1 minute'),true);
    state_value:=public.bf_trophy_wars_forest_bear_turn(state_value);
  end if;
  return state_value;
end
$$;

revoke all on function public.bf_trophy_wars_record_forest_bear_event(jsonb,jsonb),
  public.bf_trophy_wars_forest_bear_turn(jsonb),
  public.bf_trophy_wars_can_move(jsonb,jsonb,text),
  public.bf_trophy_wars_apply_attack(jsonb,text,text,text),
  public.bf_trophy_wars_apply_team_attack(jsonb,text[],text),
  public.bf_trophy_wars_bot_turn(jsonb),
  public.bf_trophy_wars_can_move_without_forest_bear(jsonb,jsonb,text),
  public.bf_trophy_wars_apply_attack_without_forest_bear(jsonb,text,text,text),
  public.bf_trophy_wars_apply_team_attack_without_forest_bear(jsonb,text[],text),
  public.bf_trophy_wars_bot_turn_without_forest_bear(jsonb)
  from public,anon,authenticated;

notify pgrst,'reload schema';
commit;
