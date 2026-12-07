begin;

create table if not exists public.bf_trophy_wars_map_layouts (
  map_id text primary key,
  node_prefix text not null unique check (char_length(node_prefix)=1),
  map_name text not null,
  points jsonb not null check (jsonb_typeof(points)='array'),
  edge_indices jsonb not null check (jsonb_typeof(edge_indices)='array'),
  north_indices integer[] not null,
  south_indices integer[] not null
);

alter table public.bf_trophy_wars_map_layouts enable row level security;
revoke all on public.bf_trophy_wars_map_layouts from public,anon,authenticated;

insert into public.bf_trophy_wars_map_layouts
  (map_id,node_prefix,map_name,points,edge_indices,north_indices,south_indices)
values
  ('elder','e','Eldertree Ring',
   '[[41.89,18.46],[59.32,18.46],[28.87,24.46],[50.62,24.46],[72.32,24.46],[77.81,29.94],[23.44,29.95],[17.42,35.95],[83.77,35.95],[13.44,50.15],[87.81,50.16],[50.41,57.76],[17.42,64.36],[83.79,64.36],[77.81,70.35],[23.42,70.36],[28.87,75.84],[50.62,75.84],[72.32,75.84],[41.91,81.85],[59.34,81.85]]'::jsonb,
   '[[0,2],[0,3],[1,3],[1,4],[1,5],[2,6],[2,7],[4,5],[4,8],[5,8],[6,7],[7,9],[8,10],[9,12],[10,13],[12,15],[12,16],[13,14],[13,18],[14,18],[14,20],[15,16],[16,19],[17,19],[17,20],[18,20]]'::jsonb,ARRAY[0,1],ARRAY[19,20]),
  ('switchback','s','Switchback Gorge',
   '[[22.19,16.45],[51.19,16.45],[80.23,16.45],[9.88,27.45],[92.5,27.45],[22.17,27.46],[51.17,27.46],[80.21,27.46],[22.17,38.46],[51.19,38.46],[80.21,38.47],[22.17,49.58],[80.21,49.58],[9.88,49.59],[51.17,49.59],[92.5,49.59],[51.17,60.76],[22.17,60.77],[80.21,60.77],[9.88,71.76],[22.17,71.76],[51.19,71.76],[92.48,71.76],[80.21,71.77],[22.17,82.73],[51.19,82.73],[80.21,82.73]]'::jsonb,
   '[[0,1],[0,5],[0,6],[1,2],[1,6],[2,6],[2,7],[3,5],[4,7],[5,6],[5,8],[6,7],[6,8],[6,9],[6,10],[7,10],[8,9],[8,11],[8,14],[9,10],[9,14],[10,12],[10,14],[11,13],[11,14],[11,17],[12,14],[12,15],[12,18],[14,16],[14,17],[14,18],[16,17],[16,18],[16,21],[17,20],[17,21],[18,21],[18,23],[19,20],[20,21],[20,24],[21,23],[21,24],[21,25],[21,26],[22,23],[23,26],[24,25],[25,26]]'::jsonb,ARRAY[0,1,2],ARRAY[24,25,26]),
  ('twinfork','t','Twin Fork Falls',
   '[[40.41,24.43],[59.39,24.43],[28.42,31.46],[49.9,31.46],[71.41,31.46],[17.4,38.44],[38.42,38.44],[61.43,38.44],[82.4,38.44],[28.42,44.45],[49.9,44.45],[71.43,44.45],[34.94,49.95],[64.86,49.95],[28.42,55.45],[49.9,55.45],[71.43,55.45],[17.4,61.46],[38.42,61.46],[61.43,61.46],[82.4,61.46],[28.42,68.45],[49.9,68.45],[71.41,68.45],[40.41,75.47],[59.39,75.47]]'::jsonb,
   '[[0,1],[0,2],[0,3],[0,5],[0,7],[1,3],[1,4],[1,6],[1,8],[2,5],[2,6],[2,10],[3,6],[3,7],[3,9],[3,11],[4,7],[4,8],[4,10],[5,9],[5,12],[6,9],[6,10],[6,13],[7,10],[7,11],[7,12],[8,11],[8,13],[9,12],[9,15],[10,12],[10,13],[10,14],[10,16],[11,13],[11,15],[12,13],[12,14],[12,15],[12,17],[12,19],[13,15],[13,16],[13,18],[13,20],[14,17],[14,18],[14,22],[15,18],[15,19],[15,21],[15,23],[16,19],[16,20],[16,22],[17,21],[17,24],[18,21],[18,22],[18,25],[19,22],[19,23],[19,24],[20,23],[20,25],[21,24],[22,24],[22,25],[23,25],[24,25]]'::jsonb,ARRAY[0,1],ARRAY[24,25]),
  ('bamboo','b','Bamboo Braid',
   '[[88.44,20.46],[11.43,20.47],[32.89,20.47],[66.91,20.47],[11.43,28.95],[88.44,28.96],[49.9,28.99],[11.41,39.45],[32.91,39.46],[66.89,39.46],[88.44,39.47],[11.43,49.95],[49.9,49.95],[88.44,49.95],[32.89,60.46],[66.91,60.46],[88.44,60.46],[11.43,60.47],[49.9,70.91],[88.44,70.95],[11.43,70.96],[11.43,79.45],[32.89,79.45],[66.91,79.45],[88.44,79.45]]'::jsonb,
    '[[0,3],[0,5],[1,2],[1,4],[2,6],[3,6],[4,7],[5,10],[6,8],[6,9],[7,8],[7,11],[8,12],[9,10],[9,12],[10,13],[11,17],[12,14],[12,15],[13,16],[14,17],[14,18],[15,16],[15,18],[16,19],[17,20],[18,22],[18,23],[19,24],[20,21],[21,22],[23,24]]'::jsonb,ARRAY[2,3],ARRAY[22,23]),
  ('jungle','j','Jungle Temple',
   '[[40.39,20.46],[59.34,20.46],[20.39,34.81],[79.34,34.81],[49.84,34.82],[32.44,40.85],[67.29,40.85],[49.84,40.86],[20.39,49.55],[32.46,49.55],[49.8,49.55],[67.27,49.55],[79.34,49.55],[32.46,58.25],[67.27,58.25],[49.84,58.26],[20.41,64.29],[79.32,64.29],[49.84,64.3],[59.34,78.65],[40.39,78.66]]'::jsonb,
   '[[0,1],[0,4],[1,4],[2,4],[2,5],[2,8],[3,4],[3,6],[3,12],[4,7],[4,10],[5,6],[5,7],[5,9],[5,13],[6,7],[6,11],[6,14],[7,10],[7,15],[8,9],[8,10],[8,16],[9,10],[9,11],[9,13],[10,11],[10,12],[10,15],[10,18],[11,12],[11,14],[12,17],[13,14],[13,15],[13,16],[14,15],[14,17],[15,18],[16,18],[17,18],[18,19],[18,20],[19,20]]'::jsonb,ARRAY[0,1],ARRAY[20,19]),
  ('hollow','h','Hollow Woods',
   '[[39.92,19.96],[59.88,19.96],[49.9,29.94],[27.34,33.64],[72.46,33.64],[49.9,36.65],[28.26,42.9],[71.54,42.9],[13.4,43.24],[86.41,43.24],[49.9,49.13],[13.4,55.08],[86.41,55.08],[28.26,55.4],[71.54,55.4],[49.9,61.65],[27.36,64.69],[72.44,64.69],[49.9,68.34],[39.92,78.75],[59.88,78.75]]'::jsonb,
   '[[0,1],[0,2],[1,2],[2,3],[2,4],[2,5],[3,6],[3,8],[4,7],[4,9],[5,6],[5,7],[5,10],[6,8],[6,10],[6,13],[7,9],[7,10],[7,14],[8,11],[9,12],[10,13],[10,14],[10,15],[11,13],[11,16],[12,14],[12,17],[13,15],[13,16],[14,15],[14,17],[15,18],[16,18],[17,18],[18,19],[18,20],[19,20]]'::jsonb,ARRAY[0,1],ARRAY[19,20]),
  ('sunpetal','u','Sunpetal Plains',
   '[[60.7,17.44],[38.93,17.45],[20.41,25.47],[39.43,25.47],[60.21,25.47],[79.18,25.47],[49.82,35.42],[14.43,35.43],[32.11,35.44],[85.23,35.44],[67.5,35.45],[14.43,49.84],[32.07,49.84],[67.5,49.84],[85.2,49.84],[49.8,49.86],[14.41,64.26],[32.09,64.26],[49.8,64.26],[67.48,64.27],[85.21,64.27],[20.39,74.26],[60.2,74.26],[79.18,74.26],[39.41,74.27],[38.95,82.25],[60.68,82.25]]'::jsonb,
   '[[0,3],[0,4],[0,5],[1,2],[1,3],[1,4],[2,7],[2,8],[3,6],[3,8],[4,6],[4,10],[5,9],[5,10],[6,12],[6,13],[6,15],[7,11],[7,12],[8,11],[8,12],[8,15],[9,13],[9,14],[10,13],[10,14],[10,15],[11,12],[11,15],[11,16],[11,17],[12,13],[12,15],[12,16],[12,17],[12,18],[13,14],[13,15],[13,18],[13,19],[13,20],[14,15],[14,19],[14,20],[15,17],[15,18],[15,19],[16,21],[17,21],[17,24],[18,22],[18,24],[19,22],[19,23],[20,23],[21,25],[22,25],[22,26],[23,26],[24,25],[24,26]]'::jsonb,ARRAY[1,0],ARRAY[25,26])
on conflict (map_id) do update set
  node_prefix=excluded.node_prefix,
  map_name=excluded.map_name,
  points=excluded.points,
  edge_indices=excluded.edge_indices,
  north_indices=excluded.north_indices,
  south_indices=excluded.south_indices;

with raw_nodes as (
  select r as row_index,c as column_index,
    jsonb_build_array(
      case c when 0 then 21.3 when 1 then 50.0 else 78.5 end,
      (array[21.5,31.3,40.6,50.0,59.6,69.2,78.8])[r+1]
    ) as point
  from generate_series(0,6) r cross join generate_series(0,2) c
),
raw_edges as (
  select jsonb_agg(jsonb_build_array(a.row_index*3+a.column_index,b.row_index*3+b.column_index)
    order by a.row_index,a.column_index,b.row_index,b.column_index) as edges
  from raw_nodes a cross join raw_nodes b
  where (a.row_index=b.row_index and abs(a.column_index-b.column_index)=1)
     or (abs(a.row_index-b.row_index)=1 and abs(a.column_index-b.column_index)<=1)
)
insert into public.bf_trophy_wars_map_layouts
  (map_id,node_prefix,map_name,points,edge_indices,north_indices,south_indices)
select 'ridgeback','r','Ridgeback Pines',
  (select jsonb_agg(point order by row_index,column_index) from raw_nodes),
  edges,ARRAY[0,1,2],ARRAY[18,19,20]
from raw_edges
on conflict (map_id) do update set
  node_prefix=excluded.node_prefix,map_name=excluded.map_name,
  points=excluded.points,edge_indices=excluded.edge_indices,
  north_indices=excluded.north_indices,south_indices=excluded.south_indices;

create or replace function public.bf_trophy_wars_map_art(p_map_id text)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  layout public.bf_trophy_wars_map_layouts;
  ids jsonb:='[]'::jsonb;
  node_id text;
  node_index integer;
  node_values jsonb;
  edge_values jsonb;
  base_values jsonb;
begin
  select * into layout from public.bf_trophy_wars_map_layouts where map_id=p_map_id;
  if layout.map_id is null then raise exception 'Unknown Trophy Wars map'; end if;

  for node_index in 0..(jsonb_array_length(layout.points)-1) loop
    if array_position(layout.north_indices,node_index) is not null then
      node_id:='r0c'||(array_position(layout.north_indices,node_index)-1)::text;
    elsif array_position(layout.south_indices,node_index) is not null then
      node_id:='r6c'||(array_position(layout.south_indices,node_index)-1)::text;
    else
      node_id:=layout.node_prefix||node_index::text;
    end if;
    ids:=ids||jsonb_build_array(node_id);
  end loop;

  with points as (
    select (entry.ordinality-1)::integer as idx,
      (entry.value->>0)::numeric as x,
      (entry.value->>1)::numeric as y,
      round((entry.value->>1)::numeric,1) as y_band
    from jsonb_array_elements(layout.points) with ordinality as entry(value,ordinality)
  ),
  ranked as (
    select idx,x,y,
      dense_rank() over(order by y_band)-1 as board_row,
      row_number() over(partition by y_band order by x)-1 as board_column
    from points
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',ids->>ranked.idx,'row',ranked.board_row,'column',ranked.board_column,'x',ranked.x,'y',ranked.y
  ) order by ranked.idx),'[]'::jsonb)
  into node_values from ranked;

  select coalesce(jsonb_agg(jsonb_build_array(
      ids->>((edge.value->>0)::integer),
      ids->>((edge.value->>1)::integer)
    ) order by edge.ordinality),'[]'::jsonb)
  into edge_values
  from jsonb_array_elements(layout.edge_indices) with ordinality as edge(value,ordinality);

  select jsonb_build_object(
    'north',(select jsonb_agg(ids->>home.node_index order by home.ordinality)
      from unnest(layout.north_indices) with ordinality as home(node_index,ordinality)),
    'south',(select jsonb_agg(ids->>home.node_index order by home.ordinality)
      from unnest(layout.south_indices) with ordinality as home(node_index,ordinality))
  ) into base_values;

  return jsonb_build_object(
    'map_id',layout.map_id,'map_name',layout.map_name,
    'nodes',node_values,'edges',edge_values,'base_nodes',base_values
  );
end
$$;

create or replace function public.bf_trophy_wars_random_map_art()
returns jsonb language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare selected_map text;
begin
  select map_id into selected_map
  from public.bf_trophy_wars_map_layouts
  order by random()
  limit 1;
  if selected_map is null then raise exception 'No Trophy Wars maps are available'; end if;
  return public.bf_trophy_wars_map_art(selected_map);
end
$$;

revoke all on function public.bf_trophy_wars_map_art(text) from public,anon,authenticated;
revoke all on function public.bf_trophy_wars_random_map_art() from public,anon,authenticated;
revoke all on function public.bf_trophy_wars_node_distance(text,text,integer),
  public.bf_trophy_wars_can_move(jsonb,jsonb,text)
  from public,anon,authenticated;

create or replace function public.bf_trophy_wars_node_distance(p_from text,p_to text,p_limit integer default 3)
returns integer language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  map_prefix text;
  map_id text;
  edges_value jsonb;
  frontier text[];
  next_frontier text[];
  visited text[];
  steps integer;
  max_steps integer:=least(12,greatest(0,coalesce(p_limit,3)));
begin
  if p_from is null or p_to is null then return null; end if;
  if p_from=p_to then return 0; end if;
  map_prefix:=case
    when p_from ~ '^r[0-6]c[0-2]$' then left(p_to,1)
    else left(p_from,1)
  end;
  select layout.map_id into map_id
  from public.bf_trophy_wars_map_layouts layout
  where layout.node_prefix=map_prefix;
  if map_id is null then return null; end if;
  edges_value:=public.bf_trophy_wars_map_art(map_id)->'edges';

  frontier:=array[p_from]::text[];
  visited:=frontier;
  for steps in 1..max_steps loop
    select coalesce(array_agg(distinct neighbor.node_id),'{}'::text[])
      into next_frontier
    from unnest(frontier) as current(node_id)
    join jsonb_array_elements(edges_value) as edge(value)
      on edge.value->>0=current.node_id or edge.value->>1=current.node_id
    cross join lateral (
      select case when edge.value->>0=current.node_id then edge.value->>1 else edge.value->>0 end as node_id
    ) neighbor
    where not neighbor.node_id=any(visited);

    if p_to=any(next_frontier) then return steps; end if;
    if cardinality(next_frontier)=0 then return null; end if;
    visited:=visited||next_frontier;
    frontier:=next_frontier;
  end loop;
  return null;
end
$$;

create or replace function public.bf_trophy_wars_can_move(p_state jsonb,p_piece jsonb,p_target text)
returns boolean language plpgsql immutable set search_path=public,pg_temp as $$
declare
  start_node text:=p_piece->>'node_id';
  max_steps integer:=coalesce((public.bf_trophy_wars_class_rules(p_piece->>'class')->>'movement')::integer,1)
    +least(1,greatest(0,coalesce((p_piece->>'movement_bonus')::integer,0)));
  can_leap boolean:=(p_piece->>'class'='leaper');
begin
  if not exists(select 1 from jsonb_array_elements(coalesce(p_state->'nodes','[]'::jsonb)) n
      where n->>'id'=p_target)
    or p_target=start_node
    or exists(select 1 from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) x
      where x->>'node_id'=p_target and coalesce((x->>'hp')::integer,0)>0) then
    return false;
  end if;

  if start_node is null then
    return exists(
      select 1 from jsonb_array_elements_text(
        coalesce(p_state->'base_nodes'->(p_piece->>'side'),'[]'::jsonb)
      ) home_node where home_node.value=p_target
    );
  end if;

  return exists(
    with recursive paths(node_id,steps,leapt,path) as (
      select start_node,0,false,array[start_node]::text[]
      union all
      select next_node.node_id,p.steps+1,
        p.leapt or (next_node.occupied_side is not null),
        p.path||next_node.node_id
      from paths p
      join jsonb_array_elements(coalesce(p_state->'edges','[]'::jsonb)) edge(value)
        on edge.value->>0=p.node_id or edge.value->>1=p.node_id
      cross join lateral (
        select case when edge.value->>0=p.node_id then edge.value->>1 else edge.value->>0 end as node_id,
          (select x->>'side'
           from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) x
           where x->>'node_id'=case when edge.value->>0=p.node_id then edge.value->>1 else edge.value->>0 end
             and coalesce((x->>'hp')::integer,0)>0
           limit 1) as occupied_side
      ) next_node
      where p.steps<max_steps
        and not (next_node.node_id=any(p.path))
        and (
          next_node.occupied_side is null
          or (can_leap and not p.leapt and next_node.occupied_side<>p_piece->>'side')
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
  powerups_value jsonb;
  board_value jsonb;
begin
  result:=public.bf_trophy_wars_create(p_request_id,p_roster);
  if coalesce((result->>'already_applied')::boolean,false) then
    if result->>'id' is null then return result; end if;
    select * into match_row from public.bf_trophy_wars_matches
      where id=(result->>'id')::uuid;
    if not found then return result; end if;
    return jsonb_build_object('id',match_row.id,'status',match_row.status,
      'state',match_row.state,'payout',match_row.payout,'already_applied',true);
  end if;

  select * into match_row from public.bf_trophy_wars_matches
    where id=(result->>'id')::uuid for update;
  if match_row.co_op_status<>'solo' then
    return jsonb_build_object('id',match_row.id,'status',match_row.status,
      'state',match_row.state,'payout',match_row.payout,'already_applied',true);
  end if;

  board_value:=public.bf_trophy_wars_random_map_art();
  select coalesce(jsonb_agg(piece.value||jsonb_build_object('node_id',null) order by piece.ordinality),'[]'::jsonb)
    into pieces_value
    from jsonb_array_elements(coalesce(match_row.state->'pieces','[]'::jsonb))
      with ordinality as piece(value,ordinality);
  with power_list as (
    select value,ordinality
    from jsonb_array_elements(coalesce(match_row.state->'powerups','[]'::jsonb))
      with ordinality as power(value,ordinality)
  ),
  candidate_nodes as (
    select node.value->>'id' as node_id,
      row_number() over(order by random()) as ordinality
    from jsonb_array_elements(board_value->'nodes') as node(value)
    where not exists (
      select 1 from jsonb_array_elements_text(board_value->'base_nodes'->'north') home
      where home.value=node.value->>'id'
    ) and not exists (
      select 1 from jsonb_array_elements_text(board_value->'base_nodes'->'south') home
      where home.value=node.value->>'id'
    )
  )
  select coalesce(jsonb_agg(
      power.value||jsonb_build_object(
        'node_id',candidate.node_id,'collected_by',null
      ) order by power.ordinality
    ),'[]'::jsonb)
  into powerups_value
  from power_list power
  join candidate_nodes candidate on candidate.ordinality=power.ordinality;
  state_value:=match_row.state||jsonb_build_object(
    'pieces',pieces_value,'powerups',powerups_value,'co_op_status','solo',
    'map_id',board_value->'map_id','map_name',board_value->'map_name',
    'nodes',board_value->'nodes','edges',board_value->'edges','base_nodes',board_value->'base_nodes'
  );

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

revoke all on function public.bf_trophy_wars_create(uuid,jsonb,boolean) from public,anon;
grant execute on function public.bf_trophy_wars_create(uuid,jsonb,boolean) to authenticated;

with board as (
  select public.bf_trophy_wars_map_art('ridgeback') as art
)
update public.bf_trophy_wars_matches match_row
set state=match_row.state||jsonb_build_object(
  'map_id',board.art->'map_id','map_name',board.art->'map_name',
  'nodes',board.art->'nodes','edges',board.art->'edges','base_nodes',board.art->'base_nodes',
  'pieces',coalesce((
    select jsonb_agg(
      case when piece.value->>'node_id' ~ '^r[1-5]c[0-2]$'
        then piece.value||jsonb_build_object('node_id','r'||(
          substring(piece.value->>'node_id' from '^r([1-5])c[0-2]$')::integer*3
          +substring(piece.value->>'node_id' from '^r[0-6]c([0-2])$')::integer
        )::text)
        else piece.value
      end order by piece.ordinality
    )
    from jsonb_array_elements(coalesce(match_row.state->'pieces','[]'::jsonb))
      with ordinality as piece(value,ordinality)
  ),'[]'::jsonb),
  'powerups',coalesce((
    select jsonb_agg(
      case when powerup.value->>'node_id' ~ '^r[1-5]c[0-2]$'
        then powerup.value||jsonb_build_object('node_id','r'||(
          substring(powerup.value->>'node_id' from '^r([1-5])c[0-2]$')::integer*3
          +substring(powerup.value->>'node_id' from '^r[0-6]c([0-2])$')::integer
        )::text)
        else powerup.value
      end order by powerup.ordinality
    )
    from jsonb_array_elements(coalesce(match_row.state->'powerups','[]'::jsonb))
      with ordinality as powerup(value,ordinality)
  ),'[]'::jsonb)
)
from board
where match_row.state->>'map_id' is null and match_row.status='active';

create or replace function public.bf_trophy_wars_bot_turn(p_state jsonb)
returns jsonb language plpgsql volatile set search_path=public,pg_temp as $$
declare
  state_value jsonb:=p_state;
  attacker_id text;
  target_id text;
  piece_id text;
  target_node text;
  source_node text;
  target_base text;
  move_count integer:=0;
  attack_done boolean:=false;
  round_step integer;
  pieces_next jsonb;
begin
  if state_value->>'winner' is not null then return state_value; end if;
  if (select count(*) from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) x
      where x->>'side'='north' and coalesce((x->>'hp')::integer,0)>0)<=2
    and (select count(*) from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) x
      where x->>'side'='south' and coalesce((x->>'hp')::integer,0)>0)>=6 then
    state_value:=state_value||jsonb_build_object('winner','south',
      'last_event',jsonb_build_object('kind','bot_forfeit','message','The opposing team forfeited.'));
    return state_value;
  end if;

  for round_step in 1..4 loop
    if not attack_done then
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
      if attacker_id is not null then
        state_value:=public.bf_trophy_wars_apply_attack(state_value,attacker_id,target_id,null);
        attack_done:=true;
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
        attack_done:=true;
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
        order by n.row desc,abs(n.column-1),random()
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
        piece_id:=null;
      else
        move_count:=2;
      end if;
    end if;
  end loop;

  if state_value->>'winner' is null then
    state_value:=state_value||jsonb_build_object('active_side','south',
      'turn_number',coalesce((state_value->>'turn_number')::integer,1)+1,
      'moves_used',0,'attack_used',false,'turn_expires_at',clock_timestamp()+interval '10 seconds');
  end if;
  return state_value;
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
        select node.value->>'id' as node_id,
          (node.value->>'row')::integer as row,
          (node.value->>'column')::integer as column
        from jsonb_array_elements(coalesce(state_value->'nodes','[]'::jsonb)) node(value)
        where public.bf_trophy_wars_can_move(state_value,p.value,node.value->>'id')
      ) n
      where p.value->>'side'='south' and p.value->>'owner_user_id'=bot_id
        and coalesce((p.value->>'hp')::integer,0)>0
      order by n.row,abs(n.column-1),random()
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

