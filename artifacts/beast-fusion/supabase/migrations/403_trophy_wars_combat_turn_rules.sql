begin;

create or replace function public.bf_trophy_wars_attacks_used(p_state jsonb)
returns integer
language sql immutable
set search_path=public,pg_temp
as $$
  select greatest(0,least(2,coalesce(
    nullif(p_state->>'attacks_used','')::integer,
    case when coalesce((p_state->>'attack_used')::boolean,false) then 1 else 0 end
  )))
$$;

create or replace function public.bf_trophy_wars_resolve_surrounds(p_state jsonb)
returns jsonb
language plpgsql volatile
set search_path=public,pg_temp
as $$
declare
  pieces_value jsonb:=coalesce(p_state->'pieces','[]'::jsonb);
  pieces_next jsonb;
  kills jsonb:='[]'::jsonb;
  kill_record jsonb;
  victim_id text;
  killer_id text;
  killer_side text;
  killer_owner_id text;
  stats_value jsonb:=coalesce(p_state->'stats','{}'::jsonb);
  stats_side jsonb;
  player_stats_value jsonb:=coalesce(p_state->'player_stats','{}'::jsonb);
  owner_stats jsonb;
  event_value jsonb:=coalesce(p_state->'last_event','{}'::jsonb);
  message_value text;
  winner_value text:=p_state->>'winner';
  actor_id text;
  actor_side text;
  north_alive integer;
  south_alive integer;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
      'victim_id',victim.value->>'id',
      'victim_name',coalesce(victim.value->>'trophy_name','A trophy'),
      'victim_side',victim.value->>'side',
      'killer_id',killer.value->>'id',
      'killer_side',killer.value->>'side',
      'killer_owner_user_id',killer.value->>'owner_user_id'
    ) order by victim.ordinality),'[]'::jsonb)
  into kills
  from jsonb_array_elements(pieces_value) with ordinality as victim(value,ordinality)
  cross join lateral (
    select enemy.value,enemy.ordinality
    from jsonb_array_elements(pieces_value) with ordinality as enemy(value,ordinality)
    where enemy.value->>'side'<>victim.value->>'side'
      and coalesce((enemy.value->>'hp')::integer,0)>0
      and enemy.value->>'node_id' is not null
      and exists (
        select 1
        from jsonb_array_elements(coalesce(p_state->'edges','[]'::jsonb)) edge(value)
        where (edge.value->>0=victim.value->>'node_id' and edge.value->>1=enemy.value->>'node_id')
           or (edge.value->>1=victim.value->>'node_id' and edge.value->>0=enemy.value->>'node_id')
      )
    order by enemy.ordinality
    limit 1
  ) killer
  where coalesce((victim.value->>'hp')::integer,0)>0
    and victim.value->>'node_id' is not null
    and (
      select count(distinct enemy.value->>'id')
      from jsonb_array_elements(pieces_value) enemy(value)
      where enemy.value->>'side'<>victim.value->>'side'
        and coalesce((enemy.value->>'hp')::integer,0)>0
        and enemy.value->>'node_id' is not null
        and exists (
          select 1
          from jsonb_array_elements(coalesce(p_state->'edges','[]'::jsonb)) edge(value)
          where (edge.value->>0=victim.value->>'node_id' and edge.value->>1=enemy.value->>'node_id')
             or (edge.value->>1=victim.value->>'node_id' and edge.value->>0=enemy.value->>'node_id')
        )
    )>=2;

  if jsonb_array_length(kills)=0 then return p_state; end if;

  for kill_record in select value from jsonb_array_elements(kills)
  loop
    victim_id:=kill_record->>'victim_id';
    killer_id:=kill_record->>'killer_id';
    killer_side:=kill_record->>'killer_side';
    killer_owner_id:=kill_record->>'killer_owner_user_id';

    select coalesce(jsonb_agg(
      case
        when piece.value->>'id'=victim_id then
          piece.value||jsonb_build_object('hp',0,'node_id',null)
        when piece.value->>'id'=killer_id then
          piece.value||jsonb_build_object(
            'knockouts',coalesce((piece.value->>'knockouts')::integer,0)+1,
            'hit_bonus',least(20,coalesce((piece.value->>'hit_bonus')::integer,0)+10)
          )
        else piece.value
      end order by piece.ordinality
    ),'[]'::jsonb)
    into pieces_next
    from jsonb_array_elements(pieces_value) with ordinality as piece(value,ordinality);
    pieces_value:=pieces_next;

    stats_side:=coalesce(stats_value->killer_side,'{}'::jsonb);
    stats_side:=jsonb_set(stats_side,'{knockouts}',
      to_jsonb(coalesce((stats_side->>'knockouts')::integer,0)+1),true);
    stats_value:=jsonb_set(stats_value,array[killer_side],stats_side,true);

    if killer_owner_id is not null then
      owner_stats:=coalesce(player_stats_value->killer_owner_id,'{"knockouts":0,"base_hits":0}'::jsonb);
      owner_stats:=jsonb_set(owner_stats,'{knockouts}',
        to_jsonb(coalesce((owner_stats->>'knockouts')::integer,0)+1),true);
      player_stats_value:=jsonb_set(player_stats_value,array[killer_owner_id],owner_stats,true);
    end if;
  end loop;

  select string_agg(kill.value->>'victim_name',', ' order by kill.ordinality)
  into message_value
  from jsonb_array_elements(kills) with ordinality as kill(value,ordinality);
  message_value:=message_value||case when jsonb_array_length(kills)=1
    then ' was surrounded and knocked out.' else ' were surrounded and knocked out.' end;
  event_value:=event_value||jsonb_build_object(
    'surrounded_knockouts',kills,
    'message',message_value
  );

  select count(*) filter (where piece.value->>'side'='north'),
         count(*) filter (where piece.value->>'side'='south')
  into north_alive,south_alive
  from jsonb_array_elements(pieces_value) piece(value)
  where coalesce((piece.value->>'hp')::integer,0)>0;

  if north_alive=0 and south_alive>0 then
    winner_value:='south';
  elsif south_alive=0 and north_alive>0 then
    winner_value:='north';
  elsif north_alive=0 and south_alive=0 then
    actor_id:=coalesce(event_value->>'piece_id',event_value->>'attacker_id');
    select piece.value->>'side' into actor_side
    from jsonb_array_elements(pieces_value) piece(value)
    where piece.value->>'id'=actor_id
    limit 1;
    winner_value:=coalesce(actor_side,kills->0->>'killer_side');
  end if;

  return p_state||jsonb_build_object(
    'pieces',pieces_value,
    'stats',stats_value,
    'player_stats',player_stats_value,
    'last_event',event_value,
    'winner',winner_value
  );
end
$$;

revoke all on function public.bf_trophy_wars_attacks_used(jsonb),
  public.bf_trophy_wars_resolve_surrounds(jsonb)
  from public,anon,authenticated;

create temporary table bf_trophy_wars_rule_patches (
  sequence integer primary key,
  routine_signature text not null,
  old_text text not null,
  new_text text not null,
  expected_occurrences integer not null
) on commit drop;

insert into pg_temp.bf_trophy_wars_rule_patches values
(10,'public.bf_trophy_wars_apply_attack_without_forest_bear(jsonb,text,text,text)',
$old$if distance=1 and (attacker->>'class'='exploder' or target->>'class'='exploder') then$old$,
$new$if distance=1 and attacker->>'class'='exploder' then$new$,1),

(20,'public.bf_trophy_wars_bot_turn_without_forest_bear(jsonb)',
$old$coalesce((x->>'hp')::integer,0)>0)>=6 then$old$,
$new$coalesce((x->>'hp')::integer,0)>0)>=5 then$new$,1),
(21,'public.bf_trophy_wars_bot_turn_without_forest_bear(jsonb)',
$old$attack_done boolean:=false;$old$,
$new$attack_count integer:=0;$new$,1),
(22,'public.bf_trophy_wars_bot_turn_without_forest_bear(jsonb)',
$old$if not attack_done then$old$,
$new$if attack_count<2 then$new$,1),
(23,'public.bf_trophy_wars_bot_turn_without_forest_bear(jsonb)',
$old$attack_done:=true;$old$,
$new$attack_count:=attack_count+1;$new$,2),
(24,'public.bf_trophy_wars_bot_turn_without_forest_bear(jsonb)',
$old$state_value:=public.bf_trophy_wars_collect_powerup(state_value,piece_id,target_node);
        piece_id:=null;$old$,
$new$state_value:=public.bf_trophy_wars_collect_powerup(state_value,piece_id,target_node);
        state_value:=public.bf_trophy_wars_resolve_surrounds(state_value);
        if state_value->>'winner' is not null then exit; end if;
        piece_id:=null;$new$,1),
(25,'public.bf_trophy_wars_bot_turn_without_forest_bear(jsonb)',
$old$'moves_used',0,'attack_used',false,'turn_expires_at'$old$,
$new$'moves_used',0,'attacks_used',0,'attack_used',false,'turn_expires_at'$new$,1),

(30,'public.bf_trophy_wars_action(uuid,uuid,text,jsonb)',
$old$if coalesce((state_value->>'attack_used')::boolean,false) then raise exception 'You have already attacked this turn'; end if;$old$,
$new$if public.bf_trophy_wars_attacks_used(state_value)>=2 then raise exception 'You have used both attacks this turn'; end if;$new$,1),
(31,'public.bf_trophy_wars_action(uuid,uuid,text,jsonb)',
$old$state_value:=state_value||jsonb_build_object('attack_used',true,
        'turn_expires_at',clock_timestamp()+interval '1 minute');$old$,
$new$state_value:=state_value||jsonb_build_object(
        'attacks_used',public.bf_trophy_wars_attacks_used(state_value)+1,
        'attack_used',public.bf_trophy_wars_attacks_used(state_value)+1>=2,
        'turn_expires_at',clock_timestamp()+interval '1 minute');$new$,1),
(32,'public.bf_trophy_wars_action(uuid,uuid,text,jsonb)',
$old$jsonb_build_object('active_side','north','moves_used',0,'attack_used',false)$old$,
$new$jsonb_build_object('active_side','north','moves_used',0,'attacks_used',0,'attack_used',false)$new$,3),
(33,'public.bf_trophy_wars_action(uuid,uuid,text,jsonb)',
$old$state_value:=public.bf_trophy_wars_collect_powerup(state_value,piece_id,target_node);$old$,
$new$state_value:=public.bf_trophy_wars_collect_powerup(state_value,piece_id,target_node);
      state_value:=public.bf_trophy_wars_resolve_surrounds(state_value);$new$,1),
(34,'public.bf_trophy_wars_action(uuid,uuid,text,jsonb)',
$old$and coalesce((state_value->>'attack_used')::boolean,false) then$old$,
$new$and public.bf_trophy_wars_attacks_used(state_value)>=2 then$new$,1),

(40,'public.bf_trophy_wars_coop_action(uuid,uuid,text,jsonb)',
$old$if coalesce((state_value->>'attack_used')::boolean,false) then raise exception 'Your team has already attacked this turn'; end if;$old$,
$new$if public.bf_trophy_wars_attacks_used(state_value)>=2 then raise exception 'Your team has used both attacks this turn'; end if;$new$,1),
(41,'public.bf_trophy_wars_coop_action(uuid,uuid,text,jsonb)',
$old$state_value:=state_value||jsonb_build_object('player_stats',player_stats,'attack_used',true,
        'turn_expires_at',clock_timestamp()+interval '1 minute');$old$,
$new$state_value:=state_value||jsonb_build_object(
        'player_stats',player_stats,
        'attacks_used',public.bf_trophy_wars_attacks_used(state_value)+1,
        'attack_used',public.bf_trophy_wars_attacks_used(state_value)+1>=2,
        'turn_expires_at',clock_timestamp()+interval '1 minute');$new$,1),
(42,'public.bf_trophy_wars_coop_action(uuid,uuid,text,jsonb)',
$old$'active_side','north','moves_used',0,'attack_used',false$old$,
$new$'active_side','north','moves_used',0,'attacks_used',0,'attack_used',false$new$,4),
(43,'public.bf_trophy_wars_coop_action(uuid,uuid,text,jsonb)',
$old$state_value:=public.bf_trophy_wars_collect_powerup(state_value,piece_id,target_node);$old$,
$new$state_value:=public.bf_trophy_wars_collect_powerup(state_value,piece_id,target_node);
      state_value:=public.bf_trophy_wars_resolve_surrounds(state_value);$new$,1),
(44,'public.bf_trophy_wars_coop_action(uuid,uuid,text,jsonb)',
$old$if state_value->>'winner' is null and state_value->>'active_side'='south'
    and state_value->>'co_op_status'='bot' then$old$,
$new$state_value:=public.bf_trophy_wars_resolve_surrounds(state_value);
  if state_value->>'winner' is null and state_value->>'active_side'='south'
    and state_value->>'co_op_status'='bot' then$new$,1),
(45,'public.bf_trophy_wars_coop_action(uuid,uuid,text,jsonb)',
$old$state_value:=public.bf_trophy_wars_coop_bot_action(state_value);$old$,
$new$state_value:=public.bf_trophy_wars_coop_bot_action(state_value);
    state_value:=public.bf_trophy_wars_resolve_surrounds(state_value);$new$,2),
(46,'public.bf_trophy_wars_coop_action(uuid,uuid,text,jsonb)',
$old$and coalesce((state_value->>'attack_used')::boolean,false) then$old$,
$new$and public.bf_trophy_wars_attacks_used(state_value)>=2 then$new$,1),

(50,'public.bf_trophy_wars_coop_bot_action(jsonb)',
$old$if coalesce((state_value->>'moves_used')::integer,0)>=2 then
    if coalesce((state_value->>'attack_used')::boolean,false) then
      state_value:=state_value||jsonb_build_object('active_side','north','moves_used',0,'attack_used',false,
        'co_op_moves','{}'::jsonb);
      state_value:=public.bf_trophy_wars_bot_turn(state_value);
    end if;
    return state_value;
  end if;$old$,
$new$if coalesce((state_value->>'moves_used')::integer,0)>=2
    and public.bf_trophy_wars_attacks_used(state_value)>=2 then
    state_value:=state_value||jsonb_build_object('active_side','north','moves_used',0,
      'attacks_used',0,'attack_used',false,'co_op_moves','{}'::jsonb);
    state_value:=public.bf_trophy_wars_bot_turn(state_value);
    return state_value;
  end if;$new$,1),
(51,'public.bf_trophy_wars_coop_bot_action(jsonb)',
$old$if not coalesce((state_value->>'attack_used')::boolean,false) then$old$,
$new$if public.bf_trophy_wars_attacks_used(state_value)<2 then$new$,1),
(52,'public.bf_trophy_wars_coop_bot_action(jsonb)',
$old$state_value:=state_value||jsonb_build_object('attack_used',true);$old$,
$new$state_value:=state_value||jsonb_build_object(
        'attacks_used',public.bf_trophy_wars_attacks_used(state_value)+1,
        'attack_used',public.bf_trophy_wars_attacks_used(state_value)+1>=2);$new$,1),
(53,'public.bf_trophy_wars_coop_bot_action(jsonb)',
$old$if state_value->>'winner' is null then
    select p.value->>'id',p.value->>'node_id',n.node_id$old$,
$new$if state_value->>'winner' is null
    and coalesce((state_value->>'moves_used')::integer,0)<2 then
    select p.value->>'id',p.value->>'node_id',n.node_id$new$,1),
(54,'public.bf_trophy_wars_coop_bot_action(jsonb)',
$old$state_value:=public.bf_trophy_wars_collect_powerup(state_value,piece_id,target_node);$old$,
$new$state_value:=public.bf_trophy_wars_collect_powerup(state_value,piece_id,target_node);
      state_value:=public.bf_trophy_wars_resolve_surrounds(state_value);$new$,1),
(55,'public.bf_trophy_wars_coop_bot_action(jsonb)',
$old$and coalesce((state_value->>'attack_used')::boolean,false) then$old$,
$new$and public.bf_trophy_wars_attacks_used(state_value)>=2 then$new$,1),
(56,'public.bf_trophy_wars_coop_bot_action(jsonb)',
$old$'active_side','north','moves_used',0,'attack_used',false,
      'co_op_moves','{}'::jsonb$old$,
$new$'active_side','north','moves_used',0,'attacks_used',0,'attack_used',false,
      'co_op_moves','{}'::jsonb$new$,1);

do $patch$
declare
  routine_row record;
  patch_row record;
  routine_oid oid;
  definition text;
  revised_definition text;
  occurrences integer;
begin
  for routine_row in
    select routine_signature,min(sequence) as first_sequence
    from pg_temp.bf_trophy_wars_rule_patches
    group by routine_signature
    order by min(sequence)
  loop
    routine_oid:=to_regprocedure(routine_row.routine_signature);
    if routine_oid is null then
      raise exception 'Trophy Wars migration could not find routine %',routine_row.routine_signature;
    end if;
    definition:=pg_get_functiondef(routine_oid);
    revised_definition:=definition;
    for patch_row in
      select * from pg_temp.bf_trophy_wars_rule_patches
      where routine_signature=routine_row.routine_signature
      order by sequence
    loop
      occurrences:=(length(revised_definition)-length(replace(revised_definition,patch_row.old_text,'')))
        /length(patch_row.old_text);
      if occurrences<>patch_row.expected_occurrences then
        raise exception 'Trophy Wars migration expected % copies of an anchor in %, found %',
          patch_row.expected_occurrences,patch_row.routine_signature,occurrences;
      end if;
      revised_definition:=replace(revised_definition,patch_row.old_text,patch_row.new_text);
    end loop;
    execute revised_definition;
  end loop;
end
$patch$;

drop table pg_temp.bf_trophy_wars_rule_patches;

notify pgrst,'reload schema';
commit;
