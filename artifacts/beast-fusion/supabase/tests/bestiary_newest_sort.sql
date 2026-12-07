begin;
do $$
declare
  suffix text := substring(gen_random_uuid()::text from 1 for 8);
  older_id uuid;
  newer_id uuid;
  result jsonb;
  test_user uuid := gen_random_uuid();
begin
  insert into public.bf_animal_catalog(name, element, power, rarity, species, art_seed, created_at)
  values ('A-sort-' || suffix, 'Air', 1, 'common', 'Sort test', 1, clock_timestamp() - interval '1 day')
  returning id into older_id;

  insert into public.bf_animal_catalog(name, element, power, rarity, species, art_seed, created_at)
  values ('Z-sort-' || suffix, 'Water', 2, 'uncommon', 'Sort test', 2, clock_timestamp() + interval '1 day')
  returning id into newer_id;

  perform set_config('request.jwt.claim.sub', test_user::text, true);

  result := public.bf_bestiary('newest', 20, 'animal', suffix, null, null, 0);
  if result->'entries'->0->>'id' <> newer_id::text then
    raise exception 'Newest Bestiary sort did not return the recently created entry first';
  end if;
  if result->'entries'->0 ? 'sort_at' then
    raise exception 'Internal sort timestamp leaked into Bestiary response';
  end if;

  result := public.bf_bestiary('catalog', 20, 'animal', suffix, null, null, 0);
  if result->'entries'->0->>'id' <> older_id::text then
    raise exception 'Catalog order stopped sorting entries by name';
  end if;
end
$$;
rollback;
