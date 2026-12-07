begin;

do $$
begin
  if not exists (
    select 1 from public.bf_trophy_wars_map_layouts where map_id='jungle'
  ) then
    raise exception 'Jungle Temple map layout is missing';
  end if;
end
$$;

update public.bf_trophy_wars_map_layouts
set edge_indices =
  edge_indices
  || case when edge_indices @> '[[16,20]]'::jsonb then '[]'::jsonb else '[[16,20]]'::jsonb end
  || case when edge_indices @> '[[17,19]]'::jsonb then '[]'::jsonb else '[[17,19]]'::jsonb end
where map_id='jungle';

do $$
begin
  if not exists (
    select 1 from public.bf_trophy_wars_map_layouts
    where map_id='jungle'
      and edge_indices @> '[[16,20]]'::jsonb
      and edge_indices @> '[[17,19]]'::jsonb
  ) then
    raise exception 'Jungle Temple South base lanes were not added';
  end if;
end
$$;

update public.bf_trophy_wars_matches
set state=jsonb_set(
      state,
      '{edges}',
      public.bf_trophy_wars_map_art('jungle')->'edges',
      true
    ),
    updated_at=clock_timestamp()
where status='active'
  and state->>'map_id'='jungle'
  and state->'edges' is distinct from public.bf_trophy_wars_map_art('jungle')->'edges';

commit;
