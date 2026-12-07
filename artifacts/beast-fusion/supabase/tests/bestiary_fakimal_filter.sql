begin;
do $$
declare
  suffix text := substring(gen_random_uuid()::text from 1 for 8);
  test_user uuid := gen_random_uuid();
  first_id uuid;
  last_id uuid;
  ability_id text;
  result jsonb;
  expected bigint;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(test_user, 'bestiary-fakimal-' || suffix || '@game.test', '{"username":"Bestiary Fakimal Test"}');
  perform set_config('request.jwt.claim.sub', test_user::text, true);
  update public.bf_catalog_presentation set art_only = false where singleton;
  select id into ability_id from public.bf_complex_ability_catalog order by id limit 1;
  assert ability_id is not null, 'The local migration fixture should provide a Fakimal ability';

  for i in 1..21 loop
    insert into public.bf_fakimal_catalog(
      name,element,power,rarity,complex_ability_id,image_path,still_image_path,animated_image_path,
      created_by,create_request,created_at
    )
    values (
      'Fakimal Filter ' || suffix || ' ' || lpad(i::text, 2, '0'),
      case when i % 2 = 0 then 'Water' else 'Air' end,
      i % 11,
      case when i % 3 = 0 then 'rare' else 'common' end,
      ability_id,
      case when i = 1 then 'catalog/fakimal-filter.png' else null end,
      case when i = 1 then 'catalog/fakimal-filter.png' else null end,
      case when i = 1 then 'catalog/fakimal-filter.mp4' else null end,
      test_user, gen_random_uuid(), clock_timestamp() + make_interval(secs => i)
    )
    returning id into last_id;
    if i = 1 then first_id := last_id; end if;
  end loop;

  result := public.bf_bestiary('catalog', 20, 'fakimal', suffix, null, null, 0);
  assert (result->>'total')::bigint = 21, 'Fakimal search should include all matching catalog entries';
  assert jsonb_array_length(result->'entries') = 20, 'Fakimal results should respect the page size';
  assert result->'entries'->0->>'id' = first_id::text, 'Catalog sort should begin with the first Fakimal name';
  assert result->'entries'->0->>'category' = 'Fakimal', 'Fakimal entries should keep their card type';
  assert result->'entries'->0->>'fakimal_still_art_path' = 'shared:catalog/fakimal-filter.png',
    'Still Fakimal artwork should use the shared catalog-art path';
  assert result->'entries'->0->>'fakimal_animated_art_path' = 'shared:catalog/fakimal-filter.mp4',
    'Animated Fakimal artwork should use the shared catalog-art path';

  result := public.bf_bestiary('catalog', 20, 'fakimal', suffix, 'Air', 'common', 0);
  select count(*) into expected from public.bf_fakimal_catalog
   where name like '%' || suffix || '%' and element = 'Air' and rarity = 'common';
  assert (result->>'total')::bigint = expected, 'Element, rarity, and search filters should compose';

  result := public.bf_bestiary('catalog', 20, 'fakimal', suffix, null, null, 1);
  assert (result->>'total')::bigint = 21, 'Paging should preserve the filtered total';
  assert jsonb_array_length(result->'entries') = 1, 'The second page should contain the remaining Fakimal';
  assert result->'entries'->0->>'id' = last_id::text, 'Catalog paging should return the final alphabetical entry';

  result := public.bf_bestiary('newest', 20, 'fakimal', suffix, null, null, 0);
  assert result->'entries'->0->>'id' = last_id::text, 'Newest sort should return the latest Fakimal first';

  result := public.bf_bestiary('catalog', 20, 'animal', suffix, null, null, 0);
  assert (result->>'total')::bigint = 0, 'Fakimals must not leak into the animal catalog';
end
$$;
rollback;
