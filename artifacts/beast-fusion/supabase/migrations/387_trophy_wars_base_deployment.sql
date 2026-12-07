begin;

create or replace function public.bf_trophy_wars_can_move(p_state jsonb,p_piece jsonb,p_target text)
returns boolean language plpgsql immutable set search_path=public,pg_temp as $$
declare
  start_node text:=p_piece->>'node_id';
  max_steps integer:=coalesce((public.bf_trophy_wars_class_rules(p_piece->>'class')->>'movement')::integer,1)
    +least(1,greatest(0,coalesce((p_piece->>'movement_bonus')::integer,0)));
  can_leap boolean:=(p_piece->>'class'='leaper');
begin
  if p_target !~ '^r[0-6]c[0-2]$' or p_target=start_node
    or exists(select 1 from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) x
      where x->>'node_id'=p_target and coalesce((x->>'hp')::integer,0)>0) then
    return false;
  end if;

  if start_node is null then
    if p_piece->>'side'='south' then
      return p_target in ('r6c0','r6c1','r6c2');
    elsif p_piece->>'side'='north' then
      return p_target in ('r0c0','r0c1','r0c2');
    end if;
    return false;
  end if;

  return exists(
    with recursive paths(node_id,steps,leapt,path) as (
      select start_node,0,false,array[start_node]::text[]
      union all
      select n.node_id,p.steps+1,
        p.leapt or (n.occupied_side is not null),
        p.path||n.node_id
      from paths p
      cross join lateral (
        select 'r'||r::text||'c'||c::text as node_id,
          (select x->>'side'
            from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) x
            where x->>'node_id'='r'||r::text||'c'||c::text
              and coalesce((x->>'hp')::integer,0)>0
            limit 1) as occupied_side
        from generate_series(0,6) r cross join generate_series(0,2) c
      ) n
      where p.steps<max_steps
        and not (n.node_id=any(p.path))
        and public.bf_trophy_wars_adjacent(p.node_id,n.node_id)
        and (
          n.occupied_side is null
          or (can_leap and not p.leapt and n.occupied_side<>p_piece->>'side')
        )
    )
    select 1 from paths where node_id=p_target and steps between 1 and max_steps
  );
end
$$;

create or replace function public.bf_trophy_wars_create(
  p_request_id uuid,p_roster jsonb,p_co_op boolean
)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  result jsonb;
  match_row public.bf_trophy_wars_matches;
  state_value jsonb;
  pieces_value jsonb;
begin
  result:=public.bf_trophy_wars_create(p_request_id,p_roster);
  if coalesce((result->>'already_applied')::boolean,false) then
    return result;
  end if;

  select * into match_row from public.bf_trophy_wars_matches
    where id=(result->>'id')::uuid for update;
  if match_row.co_op_status<>'solo' then
    return jsonb_build_object('id',match_row.id,'status',match_row.status,
      'state',match_row.state,'payout',match_row.payout,'already_applied',true);
  end if;

  select coalesce(jsonb_agg(piece.value||jsonb_build_object('node_id',null) order by piece.ordinality),'[]'::jsonb)
    into pieces_value
    from jsonb_array_elements(coalesce(match_row.state->'pieces','[]'::jsonb))
      with ordinality as piece(value,ordinality);
  state_value:=match_row.state||jsonb_build_object('pieces',pieces_value,'co_op_status','solo');

  if coalesce(p_co_op,false) then
    state_value:=state_value||jsonb_build_object(
      'co_op_status','waiting',
      'co_op_host_user_id',uid,
      'co_op_user_id',null,
      'co_op_left_user_id',null,
      'co_op_moves',jsonb_build_object(uid::text,0),
      'turn_expires_at',null,
      'last_event',jsonb_build_object('kind','co_op_waiting','message','Invite a friend to join your team before the battle begins.')
    );
    update public.bf_trophy_wars_matches
      set state=state_value,co_op_status='waiting',updated_at=clock_timestamp()
      where id=match_row.id;
  else
    update public.bf_trophy_wars_matches
      set state=state_value,updated_at=clock_timestamp()
      where id=match_row.id;
  end if;

  return jsonb_build_object(
    'id',match_row.id,'status',match_row.status,'state',state_value,
    'payout',match_row.payout,'already_applied',false
  );
end
$$;

commit;
