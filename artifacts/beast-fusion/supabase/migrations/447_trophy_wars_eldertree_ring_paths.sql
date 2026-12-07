begin;

update public.bf_trophy_wars_map_layouts
set edge_indices = '[
  [0,2],[0,3],[0,6],
  [1,3],[1,4],[1,5],
  [2,6],[2,7],
  [3,9],[3,10],
  [4,5],[4,8],
  [5,8],
  [6,7],
  [7,9],
  [8,10],
  [9,11],[9,12],
  [10,11],[10,13],
  [11,12],[11,13],
  [12,15],[12,16],[12,17],
  [13,14],[13,17],[13,18],
  [14,17],[14,18],[14,20],
  [15,16],[15,17],[15,19],
  [16,17],[16,19],
  [17,18],[17,19],[17,20],
  [18,20]
]'::jsonb
where map_id = 'elder';

update public.bf_trophy_wars_matches
set state = jsonb_set(
      state,
      '{edges}',
      public.bf_trophy_wars_map_art('elder')->'edges',
      true
    ),
    updated_at = clock_timestamp()
where status = 'active'
  and state->>'map_id' = 'elder'
  and state->'edges' is distinct from public.bf_trophy_wars_map_art('elder')->'edges';

do $$
begin
  if not exists (
    select 1
    from public.bf_trophy_wars_map_layouts
    where map_id = 'elder'
      and jsonb_array_length(edge_indices) = 40
  ) then
    raise exception 'Eldertree Ring path update did not apply';
  end if;
end
$$;

commit;
