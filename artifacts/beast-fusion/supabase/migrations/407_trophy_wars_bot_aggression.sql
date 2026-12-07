begin;

create or replace function public.bf_trophy_wars_bot_turn_without_forest_bear(p_state jsonb)
returns jsonb
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare
  state_value jsonb:=p_state;
  attacker_id text;
  target_id text;
  piece_id text;
  target_node text;
  source_node text;
  target_base text;
  move_count integer:=0;
  attack_count integer:=0;
  round_step integer;
  pieces_next jsonb;
begin
  if state_value->>'winner' is not null then return state_value; end if;
  if (select count(*) from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) x
      where x->>'side'='north' and coalesce((x->>'hp')::integer,0)>0)<=2
    and (select count(*) from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) x
      where x->>'side'='south' and coalesce((x->>'hp')::integer,0)>0)>=5 then
    state_value:=state_value||jsonb_build_object('winner','south',
      'last_event',jsonb_build_object('kind','bot_forfeit','message','The opposing team forfeited.'));
    return state_value;
  end if;

  for round_step in 1..4 loop
    if attack_count<2 then
      select a.value->>'id',t.value->>'id',null::text
        into attacker_id,target_id,target_base
        from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) a(value)
        join jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) t(value)
          on t.value->>'side'='south' and coalesce((t.value->>'hp')::integer,0)>0
        where a.value->>'side'='north' and coalesce((a.value->>'hp')::integer,0)>0
          and public.bf_trophy_wars_node_distance(a.value->>'node_id',t.value->>'node_id',2)
            <=case when a.value->>'class'='ranger' then 2 else 1 end
        order by coalesce((t.value->>'hp')::integer,1),random()
        limit 1;

      if attacker_id is null
        and coalesce((state_value->'forest_bear'->>'active')::boolean,false)
        and state_value->'forest_bear'->>'node_id' is not null then
        select a.value->>'id','forest_bear'::text,null::text
          into attacker_id,target_id,target_base
          from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) a(value)
          where a.value->>'side'='north' and coalesce((a.value->>'hp')::integer,0)>0
            and public.bf_trophy_wars_node_distance(
              a.value->>'node_id',state_value->'forest_bear'->>'node_id',2
            )<=case when a.value->>'class'='ranger' then 2 else 1 end
          order by public.bf_trophy_wars_node_distance(
            a.value->>'node_id',state_value->'forest_bear'->>'node_id',2
          ),random()
          limit 1;
      end if;

      if attacker_id is not null then
        state_value:=public.bf_trophy_wars_apply_attack(state_value,attacker_id,target_id,target_base);
        attack_count:=attack_count+1;
        if state_value->>'winner' is not null then exit; end if;
        continue;
      end if;

      select a.value->>'id',null::text,'south'::text
        into attacker_id,target_id,target_base
        from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) a(value)
        where a.value->>'side'='north' and a.value->>'class'<>'exploder'
          and coalesce((a.value->>'hp')::integer,0)>0
          and (a.value->>'node_id') ~ '^r6c[0-2]$'
        order by random() limit 1;
      if attacker_id is not null then
        state_value:=public.bf_trophy_wars_apply_attack(state_value,attacker_id,null,target_base);
        attack_count:=attack_count+1;
        if state_value->>'winner' is not null then exit; end if;
        continue;
      end if;
    end if;

    if move_count<2 then
      select p.value->>'id',p.value->>'node_id',n.node_id
        into piece_id,source_node,target_node
        from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) p(value)
        cross join lateral (
          select node.value->>'id' as node_id,
            (node.value->>'row')::integer as row,
            (node.value->>'column')::integer as column
          from jsonb_array_elements(coalesce(state_value->'nodes','[]'::jsonb)) node(value)
          where public.bf_trophy_wars_can_move(state_value,p.value,node.value->>'id')
        ) n
        where p.value->>'side'='north' and coalesce((p.value->>'hp')::integer,0)>0
        order by least(
          coalesce((
            select min(public.bf_trophy_wars_node_distance(n.node_id,enemy.value->>'node_id',80))
            from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) enemy(value)
            where enemy.value->>'side'='south'
              and coalesce((enemy.value->>'hp')::integer,0)>0
              and enemy.value->>'node_id' is not null
          ),80),
          case when coalesce((state_value->'forest_bear'->>'active')::boolean,false)
              and state_value->'forest_bear'->>'node_id' is not null
            then coalesce(public.bf_trophy_wars_node_distance(
              n.node_id,state_value->'forest_bear'->>'node_id',80
            ),80)
            else 80 end
        ),
        n.row desc,abs(n.column-1),random()
        limit 1;
      if piece_id is not null then
        select coalesce(jsonb_agg(case when value->>'id'=piece_id
          then value||jsonb_build_object('node_id',target_node) else value end order by ordinal),'[]'::jsonb)
          into pieces_next
          from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) with ordinality as items(value,ordinal);
        state_value:=state_value||jsonb_build_object('pieces',pieces_next);
        move_count:=move_count+1;
        state_value:=state_value||jsonb_build_object('last_event',jsonb_build_object(
          'kind','bot_move','piece_id',piece_id,'from',source_node,'to',target_node));
        state_value:=public.bf_trophy_wars_collect_powerup(state_value,piece_id,target_node);
        state_value:=public.bf_trophy_wars_resolve_board_rules(state_value);
        if state_value->>'winner' is not null then exit; end if;
        piece_id:=null;
      else
        move_count:=2;
      end if;
    end if;
  end loop;

  if state_value->>'winner' is null then
    state_value:=state_value||jsonb_build_object('active_side','south',
      'turn_number',coalesce((state_value->>'turn_number')::integer,1)+1,
      'moves_used',0,'attacks_used',0,'attack_used',false,'turn_expires_at',clock_timestamp()+interval '1 minute');
  end if;
  return state_value;
end
$function$;

create or replace function public.bf_trophy_wars_coop_bot_action(p_state jsonb)
returns jsonb
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare
  state_value jsonb:=p_state;
  bot_id text:=coalesce(p_state->>'co_op_bot_user_id',p_state->>'co_op_left_user_id');
  coop_moves jsonb:=coalesce(p_state->'co_op_moves','{}'::jsonb);
  attacker_id text;
  target_id text;
  target_base text;
  piece_id text;
  source_node text;
  target_node text;
  pieces_next jsonb;
begin
  if bot_id is null or state_value->>'winner' is not null
    or state_value->>'active_side'<>'south'
    or coalesce((coop_moves->>bot_id)::integer,0)>0 then
    return state_value;
  end if;
  if coalesce((state_value->>'moves_used')::integer,0)>=2
    and public.bf_trophy_wars_attacks_used(state_value)>=2 then
    state_value:=state_value||jsonb_build_object('active_side','north','moves_used',0,
      'attacks_used',0,'attack_used',false,'co_op_moves','{}'::jsonb);
    state_value:=public.bf_trophy_wars_bot_turn(state_value);
    return state_value;
  end if;

  if public.bf_trophy_wars_attacks_used(state_value)<2 then
    select a.value->>'id',t.value->>'id',null::text
      into attacker_id,target_id,target_base
      from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) a(value)
      join jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) t(value)
        on t.value->>'side'='north' and coalesce((t.value->>'hp')::integer,0)>0
      where a.value->>'side'='south' and a.value->>'owner_user_id'=bot_id
        and coalesce((a.value->>'hp')::integer,0)>0
        and public.bf_trophy_wars_node_distance(a.value->>'node_id',t.value->>'node_id',2)
          <=case when a.value->>'class'='ranger' then 2 else 1 end
      order by coalesce((t.value->>'hp')::integer,1),random() limit 1;

    if attacker_id is null
      and coalesce((state_value->'forest_bear'->>'active')::boolean,false)
      and state_value->'forest_bear'->>'node_id' is not null then
      select a.value->>'id','forest_bear'::text,null::text
        into attacker_id,target_id,target_base
        from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) a(value)
        where a.value->>'side'='south' and a.value->>'owner_user_id'=bot_id
          and coalesce((a.value->>'hp')::integer,0)>0
          and public.bf_trophy_wars_node_distance(
            a.value->>'node_id',state_value->'forest_bear'->>'node_id',2
          )<=case when a.value->>'class'='ranger' then 2 else 1 end
        order by public.bf_trophy_wars_node_distance(
          a.value->>'node_id',state_value->'forest_bear'->>'node_id',2
        ),random()
        limit 1;
    end if;

    if attacker_id is null then
      select a.value->>'id',null::text,'north'::text
        into attacker_id,target_id,target_base
        from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) a(value)
        where a.value->>'side'='south' and a.value->>'owner_user_id'=bot_id
          and a.value->>'class'<>'exploder'
          and coalesce((a.value->>'hp')::integer,0)>0
          and (a.value->>'node_id') ~ '^r0c[0-2]$'
        order by random() limit 1;
    end if;

    if attacker_id is not null then
      state_value:=public.bf_trophy_wars_apply_attack(state_value,attacker_id,target_id,target_base);
      state_value:=state_value||jsonb_build_object(
        'attacks_used',public.bf_trophy_wars_attacks_used(state_value)+1,
        'attack_used',public.bf_trophy_wars_attacks_used(state_value)+1>=2);
    end if;
  end if;

  if state_value->>'winner' is null
    and coalesce((state_value->>'moves_used')::integer,0)<2 then
    select p.value->>'id',p.value->>'node_id',n.node_id
      into piece_id,source_node,target_node
      from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) p(value)
      cross join lateral (
        select node.value->>'id' as node_id,
          (node.value->>'row')::integer as row,
          (node.value->>'column')::integer as column
        from jsonb_array_elements(coalesce(state_value->'nodes','[]'::jsonb)) node(value)
        where public.bf_trophy_wars_can_move(state_value,p.value,node.value->>'id')
      ) n
      where p.value->>'side'='south' and p.value->>'owner_user_id'=bot_id
        and coalesce((p.value->>'hp')::integer,0)>0
      order by least(
        coalesce((
          select min(public.bf_trophy_wars_node_distance(n.node_id,enemy.value->>'node_id',80))
          from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) enemy(value)
          where enemy.value->>'side'='north'
            and coalesce((enemy.value->>'hp')::integer,0)>0
            and enemy.value->>'node_id' is not null
        ),80),
        case when coalesce((state_value->'forest_bear'->>'active')::boolean,false)
            and state_value->'forest_bear'->>'node_id' is not null
          then coalesce(public.bf_trophy_wars_node_distance(
            n.node_id,state_value->'forest_bear'->>'node_id',80
          ),80)
          else 80 end
      ),
      n.row,abs(n.column-1),random()
      limit 1;
    if piece_id is not null then
      select coalesce(jsonb_agg(case when value->>'id'=piece_id
        then value||jsonb_build_object('node_id',target_node) else value end order by ordinal),'[]'::jsonb)
        into pieces_next
        from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) with ordinality as items(value,ordinal);
      state_value:=state_value||jsonb_build_object('pieces',pieces_next,
        'last_event',jsonb_build_object('kind','coop_bot_move','piece_id',piece_id,'from',source_node,'to',target_node));
      state_value:=public.bf_trophy_wars_collect_powerup(state_value,piece_id,target_node);
      state_value:=public.bf_trophy_wars_resolve_board_rules(state_value);
    end if;
  end if;

  coop_moves:=jsonb_set(coop_moves,array[bot_id],to_jsonb(1),true);
  state_value:=state_value||jsonb_build_object('co_op_moves',coop_moves,
    'moves_used',least(2,coalesce((state_value->>'moves_used')::integer,0)+1));
  if state_value->>'winner' is null
    and coalesce((state_value->>'moves_used')::integer,0)>=2
    and public.bf_trophy_wars_attacks_used(state_value)>=2 then
    state_value:=state_value||jsonb_build_object('active_side','north','moves_used',0,'attacks_used',0,'attack_used',false,
      'co_op_moves','{}'::jsonb);
    state_value:=public.bf_trophy_wars_bot_turn(state_value);
  end if;
  return state_value;
end
$function$;

commit;
