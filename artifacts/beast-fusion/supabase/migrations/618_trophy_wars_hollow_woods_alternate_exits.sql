begin;

do $$
begin
  if not exists (
    select 1 from public.bf_trophy_wars_map_layouts where map_id='hollow'
  ) then
    raise exception 'Hollow Woods map layout is missing';
  end if;
end
$$;

-- Keep the center path, but give each side two independent first landings.
update public.bf_trophy_wars_map_layouts
set edge_indices =
  edge_indices
  || case when edge_indices @> '[[0,3]]'::jsonb then '[]'::jsonb else '[[0,3]]'::jsonb end
  || case when edge_indices @> '[[1,4]]'::jsonb then '[]'::jsonb else '[[1,4]]'::jsonb end
  || case when edge_indices @> '[[16,19]]'::jsonb then '[]'::jsonb else '[[16,19]]'::jsonb end
  || case when edge_indices @> '[[17,20]]'::jsonb then '[]'::jsonb else '[[17,20]]'::jsonb end
where map_id='hollow';

-- Matches persist their graph, so repair active Hollow Woods games too.
update public.bf_trophy_wars_matches
set state=jsonb_set(
      state,
      '{edges}',
      public.bf_trophy_wars_map_art('hollow')->'edges',
      true
    ),
    updated_at=clock_timestamp()
where status='active'
  and state->>'map_id'='hollow'
  and state->'edges' is distinct from public.bf_trophy_wars_map_art('hollow')->'edges';

do $$
begin
  if not exists (
    select 1 from public.bf_trophy_wars_map_layouts
    where map_id='hollow'
      and edge_indices @> '[[0,3]]'::jsonb
      and edge_indices @> '[[1,4]]'::jsonb
      and edge_indices @> '[[16,19]]'::jsonb
      and edge_indices @> '[[17,20]]'::jsonb
  ) then
    raise exception 'Hollow Woods alternate entrances were not added';
  end if;
end
$$;

commit;
