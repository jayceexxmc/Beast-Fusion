begin;

create or replace function public.bf_trophy_wars_bot_surround_score(
  p_state jsonb,
  p_piece_id text,
  p_destination text
)
returns integer
language sql
stable
set search_path to 'public', 'pg_temp'
as $function$
  select count(*)::integer
  from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) victim(value)
  join jsonb_array_elements(coalesce(p_state->'nodes','[]'::jsonb)) victim_node(value)
    on victim_node.value->>'id'=victim.value->>'node_id'
  cross join lateral (
    select mover.value->>'side' as side
    from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) mover(value)
    where mover.value->>'id'=p_piece_id
      and coalesce((mover.value->>'hp')::integer,0)>0
  ) moving
  join jsonb_array_elements(coalesce(p_state->'nodes','[]'::jsonb)) destination_node(value)
    on destination_node.value->>'id'=p_destination
  where victim.value->>'side'<>moving.side
    and victim.value->>'id'<>p_piece_id
    and coalesce(victim.value->>'class','')<>'leaper'
    and coalesce((victim.value->>'hp')::integer,0)>0
    and (
      (
        (destination_node.value->>'row')::integer < (victim_node.value->>'row')::integer
        and exists (
          select 1
          from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) friend(value)
          join jsonb_array_elements(coalesce(p_state->'nodes','[]'::jsonb)) friend_node(value)
            on friend_node.value->>'id'=friend.value->>'node_id'
          where friend.value->>'side'=moving.side
            and friend.value->>'id'<>p_piece_id
            and coalesce((friend.value->>'hp')::integer,0)>0
            and (friend_node.value->>'row')::integer > (victim_node.value->>'row')::integer
            and exists (
              select 1
              from jsonb_array_elements(coalesce(p_state->'edges','[]'::jsonb)) edge(value)
              where (edge.value->>0=victim.value->>'node_id' and edge.value->>1=friend.value->>'node_id')
                 or (edge.value->>1=victim.value->>'node_id' and edge.value->>0=friend.value->>'node_id')
            )
        )
      )
      or
      (
        (destination_node.value->>'row')::integer > (victim_node.value->>'row')::integer
        and exists (
          select 1
          from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) friend(value)
          join jsonb_array_elements(coalesce(p_state->'nodes','[]'::jsonb)) friend_node(value)
            on friend_node.value->>'id'=friend.value->>'node_id'
          where friend.value->>'side'=moving.side
            and friend.value->>'id'<>p_piece_id
            and coalesce((friend.value->>'hp')::integer,0)>0
            and (friend_node.value->>'row')::integer < (victim_node.value->>'row')::integer
            and exists (
              select 1
              from jsonb_array_elements(coalesce(p_state->'edges','[]'::jsonb)) edge(value)
              where (edge.value->>0=victim.value->>'node_id' and edge.value->>1=friend.value->>'node_id')
                 or (edge.value->>1=victim.value->>'node_id' and edge.value->>0=friend.value->>'node_id')
            )
        )
      )
    )
    and exists (
      select 1
      from jsonb_array_elements(coalesce(p_state->'edges','[]'::jsonb)) edge(value)
      where (edge.value->>0=victim.value->>'node_id' and edge.value->>1=p_destination)
         or (edge.value->>1=victim.value->>'node_id' and edge.value->>0=p_destination)
    )
$function$;

revoke all on function public.bf_trophy_wars_bot_surround_score(jsonb,text,text)
  from public,anon,authenticated;
grant execute on function public.bf_trophy_wars_bot_surround_score(jsonb,text,text)
  to authenticated,service_role;

create or replace function public.bf_trophy_wars_bot_choose_move(
  p_state jsonb,
  p_side text,
  p_owner_user_id text,
  p_strategy text,
  p_retreat boolean,
  p_random_move boolean,
  p_seek_powerup boolean
)
returns jsonb
language sql
volatile
set search_path to 'public', 'pg_temp'
as $function$
  with own_bases(node_id) as (
    select base.value
    from jsonb_array_elements_text(coalesce(p_state->'base_nodes'->p_side,'[]'::jsonb)) base(value)
    union all
    select node.value->>'id'
    from jsonb_array_elements(coalesce(p_state->'nodes','[]'::jsonb)) node(value)
    where coalesce(jsonb_array_length(p_state->'base_nodes'->p_side),0)=0
      and (node.value->>'row')::integer=(
        select case when p_side='north' then min((candidate.value->>'row')::integer)
                    else max((candidate.value->>'row')::integer) end
        from jsonb_array_elements(coalesce(p_state->'nodes','[]'::jsonb)) candidate(value)
      )
  ),
  enemy_bases(node_id) as (
    select base.value
    from jsonb_array_elements_text(coalesce(
      p_state->'base_nodes'->(case when p_side='north' then 'south' else 'north' end),
      '[]'::jsonb
    )) base(value)
    union all
    select node.value->>'id'
    from jsonb_array_elements(coalesce(p_state->'nodes','[]'::jsonb)) node(value)
    where coalesce(jsonb_array_length(
        p_state->'base_nodes'->(case when p_side='north' then 'south' else 'north' end)
      ),0)=0
      and (node.value->>'row')::integer=(
        select case when p_side='north' then max((candidate.value->>'row')::integer)
                    else min((candidate.value->>'row')::integer) end
        from jsonb_array_elements(coalesce(p_state->'nodes','[]'::jsonb)) candidate(value)
      )
  ),
  home_pressure(threatened) as (
    select exists (
      select 1
      from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) enemy(value)
      where enemy.value->>'side'<>p_side
        and coalesce((enemy.value->>'hp')::integer,0)>0
        and enemy.value->>'node_id' is not null
        and exists (
          select 1
          from own_bases base
          where public.bf_trophy_wars_node_distance(enemy.value->>'node_id',base.node_id,3)<=3
        )
    )
  ),
  candidates as (
    select piece.value as piece_value,
      piece.value->>'id' as piece_id,
      piece.value->>'node_id' as source_node,
      target.value->>'id' as target_node
    from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) piece(value)
    cross join jsonb_array_elements(coalesce(p_state->'nodes','[]'::jsonb)) target(value)
    where piece.value->>'side'=p_side
      and (p_owner_user_id is null or piece.value->>'owner_user_id'=p_owner_user_id)
      and coalesce((piece.value->>'hp')::integer,0)>0
      and public.bf_trophy_wars_can_move(p_state,piece.value,target.value->>'id')
  ),
  scored as (
    select candidate.*,
      coalesce((
        select min(public.bf_trophy_wars_node_distance(candidate.target_node,base.node_id,80))
        from own_bases base
      ),80)::numeric as own_base_distance,
      coalesce((
        select min(public.bf_trophy_wars_node_distance(candidate.target_node,base.node_id,80))
        from enemy_bases base
      ),80)::numeric as enemy_base_distance,
      least(
        coalesce((
          select min(public.bf_trophy_wars_node_distance(candidate.target_node,enemy.value->>'node_id',80))
          from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) enemy(value)
          where enemy.value->>'side'<>p_side
            and coalesce((enemy.value->>'hp')::integer,0)>0
            and enemy.value->>'node_id' is not null
        ),80),
        case when coalesce((p_state->'forest_bear'->>'active')::boolean,false)
            and p_state->'forest_bear'->>'node_id' is not null
          then coalesce(public.bf_trophy_wars_node_distance(
            candidate.target_node,p_state->'forest_bear'->>'node_id',80
          ),80)
          else 80 end
      )::numeric as enemy_distance,
      (
        select count(*)::integer
        from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) enemy(value)
        where enemy.value->>'side'<>p_side
          and coalesce((enemy.value->>'hp')::integer,0)>0
          and enemy.value->>'node_id' is not null
          and public.bf_trophy_wars_node_distance(candidate.target_node,enemy.value->>'node_id',2)<=2
      ) as enemies_at_destination,
      (
        select count(*)::integer
        from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) friend(value)
        where friend.value->>'side'=p_side
          and friend.value->>'id'<>candidate.piece_id
          and coalesce((friend.value->>'hp')::integer,0)>0
          and friend.value->>'node_id' is not null
          and public.bf_trophy_wars_node_distance(candidate.target_node,friend.value->>'node_id',2)<=2
      ) as friends_at_destination,
      (
        select count(*)::integer
        from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) enemy(value)
        where enemy.value->>'side'<>p_side
          and coalesce((enemy.value->>'hp')::integer,0)>0
          and enemy.value->>'node_id' is not null
          and candidate.source_node is not null
          and public.bf_trophy_wars_node_distance(candidate.source_node,enemy.value->>'node_id',2)<=2
      ) as enemies_at_source,
      (
        select count(*)::integer
        from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) friend(value)
        where friend.value->>'side'=p_side
          and friend.value->>'id'<>candidate.piece_id
          and coalesce((friend.value->>'hp')::integer,0)>0
          and friend.value->>'node_id' is not null
          and candidate.source_node is not null
          and public.bf_trophy_wars_node_distance(candidate.source_node,friend.value->>'node_id',2)<=2
      ) as friends_at_source,
      coalesce(public.bf_trophy_wars_bot_surround_score(
        p_state,candidate.piece_id,candidate.target_node
      ),0) as surround_score,
      home_pressure.threatened as home_threatened
    from candidates candidate
    cross join home_pressure
  ),
  priorities as (
    select scored.*,
      p_retreat and source_node is not null
        and coalesce(enemies_at_source,0)>coalesce(friends_at_source,0) as should_retreat,
      coalesce(enemies_at_destination,0)<=coalesce(friends_at_destination,0)+1 as safe_random_move,
      case
        when p_strategy='aggressive' then enemy_distance*1.6+enemy_base_distance*0.55
        when p_strategy='defender' and home_threatened then own_base_distance*2.4+enemy_distance*0.3
        when p_strategy='defender' then enemy_base_distance*1.7+enemy_distance*0.3
        else enemy_distance*1.15+enemy_base_distance*0.9
      end
      + case when p_seek_powerup and exists (
          select 1
          from jsonb_array_elements(coalesce(p_state->'powerups','[]'::jsonb)) powerup(value)
          where powerup.value->>'collected_by' is null
        )
        then coalesce(public.bf_trophy_wars_nearest_powerup_distance(p_state,target_node),80)*0.35
        else 0 end
      - surround_score*40 as strategy_score
    from scored
  )
  select jsonb_build_object(
    'piece_id',piece_id,
    'from',source_node,
    'to',target_node
  )
  from priorities
  order by
    case when source_node is null then 0 else 1 end,
    case when should_retreat then 0 else 1 end,
    case when p_random_move and safe_random_move and not should_retreat then 0 else 1 end,
    case
      when should_retreat then -enemy_distance*3+own_base_distance*0.5
      when p_random_move and safe_random_move then 0
      else strategy_score
    end,
    random()
  limit 1
$function$;

revoke all on function public.bf_trophy_wars_bot_choose_move(jsonb,text,text,text,boolean,boolean,boolean)
  from public,anon,authenticated;
grant execute on function public.bf_trophy_wars_bot_choose_move(jsonb,text,text,text,boolean,boolean,boolean)
  to authenticated,service_role;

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
  before_attack jsonb;
  move_choice jsonb;
  strategy_value text;
  random_move boolean;
  retreat_move boolean;
  seek_powerup boolean;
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

  strategy_value:=state_value->>'bot_strategy';
  if strategy_value is null or strategy_value not in ('aggressive','defender','mixed') then
    strategy_value:=(array['aggressive','defender','mixed'])[1+floor(random()*3)::integer];
  end if;
  state_value:=jsonb_set(state_value,'{bot_strategy}',to_jsonb(strategy_value),true);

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
          and (
            strategy_value<>'defender'
            or exists (
              select 1
              from jsonb_array_elements_text(coalesce(state_value->'base_nodes'->'north','[]'::jsonb)) home(value)
              where public.bf_trophy_wars_node_distance(t.value->>'node_id',home.value,3)<=3
            )
          )
        order by
          case when strategy_value='defender' then coalesce((
            select min(public.bf_trophy_wars_node_distance(t.value->>'node_id',home.value,80))
            from jsonb_array_elements_text(coalesce(state_value->'base_nodes'->'north','[]'::jsonb)) home(value)
          ),80) else 0 end,
          coalesce((t.value->>'hp')::integer,1),
          case when strategy_value='aggressive' then random() else 0 end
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
        before_attack:=state_value;
        state_value:=public.bf_trophy_wars_apply_attack(state_value,attacker_id,target_id,target_base);
        state_value:=public.bf_trophy_wars_record_bot_attack(before_attack,state_value);
        attack_count:=attack_count+1;
        if state_value->>'winner' is not null then exit; end if;
        continue;
      end if;

      select a.value->>'id',null::text,'south'::text
        into attacker_id,target_id,target_base
        from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) a(value)
        where a.value->>'side'='north' and a.value->>'class'<>'exploder'
          and coalesce((a.value->>'hp')::integer,0)>0
          and (
            exists (
              select 1
              from jsonb_array_elements_text(coalesce(state_value->'base_nodes'->'south','[]'::jsonb)) enemy_base(value)
              where enemy_base.value=a.value->>'node_id'
            )
            or (coalesce(jsonb_array_length(state_value->'base_nodes'->'south'),0)=0
              and a.value->>'node_id' ~ '^r6c[0-2]$')
          )
        order by random() limit 1;
      if attacker_id is not null then
        before_attack:=state_value;
        state_value:=public.bf_trophy_wars_apply_attack(state_value,attacker_id,null,target_base);
        state_value:=public.bf_trophy_wars_record_bot_attack(before_attack,state_value);
        attack_count:=attack_count+1;
        if state_value->>'winner' is not null then exit; end if;
        continue;
      end if;
    end if;

    if move_count<2 then
      random_move:=random()<0.14;
      retreat_move:=random()<case when strategy_value='defender' then 0.48 else 0.32 end;
      seek_powerup:=random()<0.45;
      move_choice:=public.bf_trophy_wars_bot_choose_move(
        state_value,'north',null,strategy_value,retreat_move,random_move,seek_powerup
      );
      piece_id:=move_choice->>'piece_id';
      source_node:=move_choice->>'from';
      target_node:=move_choice->>'to';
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
  before_attack jsonb;
  move_choice jsonb;
  strategy_value text;
  random_move boolean;
  retreat_move boolean;
  seek_powerup boolean:=random()<0.45;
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

  strategy_value:=state_value->>'co_op_bot_strategy';
  if strategy_value is null or strategy_value not in ('aggressive','defender','mixed') then
    strategy_value:=(array['aggressive','defender','mixed'])[1+floor(random()*3)::integer];
  end if;
  state_value:=jsonb_set(state_value,'{co_op_bot_strategy}',to_jsonb(strategy_value),true);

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
        and (
          strategy_value<>'defender'
          or exists (
            select 1
            from jsonb_array_elements_text(coalesce(state_value->'base_nodes'->'south','[]'::jsonb)) home(value)
            where public.bf_trophy_wars_node_distance(t.value->>'node_id',home.value,3)<=3
          )
        )
      order by
        case when strategy_value='defender' then coalesce((
          select min(public.bf_trophy_wars_node_distance(t.value->>'node_id',home.value,80))
          from jsonb_array_elements_text(coalesce(state_value->'base_nodes'->'south','[]'::jsonb)) home(value)
        ),80) else 0 end,
        coalesce((t.value->>'hp')::integer,1),
        case when strategy_value='aggressive' then random() else 0 end
      limit 1;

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
          and (
            exists (
              select 1
              from jsonb_array_elements_text(coalesce(state_value->'base_nodes'->'north','[]'::jsonb)) enemy_base(value)
              where enemy_base.value=a.value->>'node_id'
            )
            or (coalesce(jsonb_array_length(state_value->'base_nodes'->'north'),0)=0
              and a.value->>'node_id' ~ '^r0c[0-2]$')
          )
        order by random() limit 1;
    end if;

    if attacker_id is not null then
      before_attack:=state_value;
      state_value:=public.bf_trophy_wars_apply_attack(state_value,attacker_id,target_id,target_base);
      state_value:=public.bf_trophy_wars_record_bot_attack(before_attack,state_value);
      state_value:=state_value||jsonb_build_object(
        'attacks_used',public.bf_trophy_wars_attacks_used(state_value)+1,
        'attack_used',public.bf_trophy_wars_attacks_used(state_value)+1>=2);
    end if;
  end if;

  if state_value->>'winner' is null
    and coalesce((state_value->>'moves_used')::integer,0)<2 then
    random_move:=random()<0.14;
    retreat_move:=random()<case when strategy_value='defender' then 0.48 else 0.32 end;
    seek_powerup:=random()<0.45;
    move_choice:=public.bf_trophy_wars_bot_choose_move(
      state_value,'south',bot_id,strategy_value,retreat_move,random_move,seek_powerup
    );
    piece_id:=move_choice->>'piece_id';
    source_node:=move_choice->>'from';
    target_node:=move_choice->>'to';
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
