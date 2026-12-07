begin;

create or replace function public.bf_trophy_wars_join(p_match_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  match_row public.bf_trophy_wars_matches;
  state_value jsonb;
begin
  if uid is null then raise exception 'Sign in to join Trophy Wars'; end if;
  if p_match_id is null then raise exception 'This Trophy Wars invitation is invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended('trophy-wars:'||uid::text,0));
  select * into match_row from public.bf_trophy_wars_matches where id=p_match_id for update;
  if match_row.id is null or match_row.status<>'active'
    or match_row.co_op_status<>'waiting'
    or match_row.co_op_invited_user_id is distinct from uid then
    raise exception 'This Trophy Wars invitation is no longer available';
  end if;
  if match_row.created_at<clock_timestamp()-interval '30 minutes' then
    raise exception 'This Trophy Wars invitation expired';
  end if;
  if exists(select 1 from public.bf_trophy_wars_matches
      where status='active' and (user_id=uid or co_op_user_id=uid)) then
    raise exception 'Finish or leave your active Trophy Wars match first';
  end if;
  state_value:=match_row.state||jsonb_build_object(
    'co_op_status','playing',
    'co_op_user_id',uid,
    'co_op_moves',jsonb_build_object(match_row.user_id::text,0,uid::text,0),
    'player_stats',jsonb_build_object(
      match_row.user_id::text,jsonb_build_object('knockouts',0,'base_hits',0),
      uid::text,jsonb_build_object('knockouts',0,'base_hits',0)
    ),
    'turn_expires_at',clock_timestamp()+interval '10 seconds',
    'last_event',jsonb_build_object('kind','co_op_joined','message','Your teammate joined. You each control three trophies.')
  );
  update public.bf_trophy_wars_matches
    set co_op_user_id=uid,co_op_status='playing',state=state_value,updated_at=clock_timestamp()
    where id=p_match_id returning * into match_row;
  insert into public.bf_trophy_wars_gems(user_id,balance) values(uid,0) on conflict do nothing;
  return jsonb_build_object('id',match_row.id,'status',match_row.status,
    'state',match_row.state,'payout',match_row.payout,'already_applied',false);
end
$$;

create or replace function public.bf_trophy_wars_coop_bot_action(p_state jsonb)
returns jsonb language plpgsql volatile set search_path=public,pg_temp as $$
declare
  state_value jsonb:=p_state;
  bot_id text:=p_state->>'co_op_left_user_id';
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
  if coalesce((state_value->>'moves_used')::integer,0)>=2 then
    if coalesce((state_value->>'attack_used')::boolean,false) then
      state_value:=state_value||jsonb_build_object('active_side','north','moves_used',0,'attack_used',false,
        'co_op_moves','{}'::jsonb);
      state_value:=public.bf_trophy_wars_bot_turn(state_value);
    end if;
    return state_value;
  end if;
  if not coalesce((state_value->>'attack_used')::boolean,false) then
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
      state_value:=state_value||jsonb_build_object('attack_used',true);
    end if;
  end if;
  if state_value->>'winner' is null then
    select p.value->>'id',p.value->>'node_id',n.node_id
      into piece_id,source_node,target_node
      from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) p(value)
      cross join lateral (
        select 'r'||r::text||'c'||c::text as node_id,r as row,c as column
        from generate_series(0,6) r cross join generate_series(0,2) c
        where public.bf_trophy_wars_can_move(state_value,p.value,'r'||r::text||'c'||c::text)
      ) n
      where p.value->>'side'='south' and p.value->>'owner_user_id'=bot_id
        and coalesce((p.value->>'hp')::integer,0)>0
        and not exists(select 1 from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) x
          where x->>'node_id'=n.node_id and coalesce((x->>'hp')::integer,0)>0)
      order by case when n.row<substring(p.value->>'node_id' from '^r([0-6])c[0-2]$')::integer then 0 else 1 end,
        n.row,abs(n.column-substring(p.value->>'node_id' from '^r[0-6]c([0-2])$')::integer),random()
      limit 1;
    if piece_id is not null then
      select coalesce(jsonb_agg(case when value->>'id'=piece_id
        then value||jsonb_build_object('node_id',target_node) else value end order by ordinal),'[]'::jsonb)
        into pieces_next
        from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) with ordinality as items(value,ordinal);
      state_value:=state_value||jsonb_build_object('pieces',pieces_next,
        'last_event',jsonb_build_object('kind','coop_bot_move','piece_id',piece_id,'from',source_node,'to',target_node));
      state_value:=public.bf_trophy_wars_collect_powerup(state_value,piece_id,target_node);
    end if;
  end if;
  coop_moves:=jsonb_set(coop_moves,array[bot_id],to_jsonb(1),true);
  state_value:=state_value||jsonb_build_object('co_op_moves',coop_moves,
    'moves_used',least(2,coalesce((state_value->>'moves_used')::integer,0)+1));
  if state_value->>'winner' is null
    and coalesce((state_value->>'moves_used')::integer,0)>=2
    and coalesce((state_value->>'attack_used')::boolean,false) then
    state_value:=state_value||jsonb_build_object('active_side','north','moves_used',0,'attack_used',false,
      'co_op_moves','{}'::jsonb);
    state_value:=public.bf_trophy_wars_bot_turn(state_value);
  end if;
  return state_value;
end
$$;

notify pgrst,'reload schema';
commit;
