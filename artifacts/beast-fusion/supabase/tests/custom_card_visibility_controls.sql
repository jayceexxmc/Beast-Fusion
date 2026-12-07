begin;

do $test$
declare
  creator_id uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  card_id_value uuid;
  request_id_value uuid;
  catalog_id_value uuid;
  first_catalog_id uuid;
  visibility jsonb;
  bestiary_result jsonb;
  is_public_custom_value boolean;
  eligible_value boolean;
begin
  insert into auth.users(id, email, raw_user_meta_data)
  values
    (creator_id, 'custom-visibility-creator@test.invalid', '{"username":"VisibilityCreator"}'),
    (other_id, 'custom-visibility-other@test.invalid', '{"username":"VisibilityOther"}');

  perform set_config('request.jwt.claim.sub', creator_id::text, true);
  perform public.initialize_profile();

  insert into public.cards(
    owner_id, name, image_path, element, power, category, description, rarity, crop_x, crop_y
  )
  values(
    creator_id, 'Visibility Probe', 'shared:custom-cards/visibility-probe.webp',
    'Air', 5, 'Animal', 'A test custom card.', 'rare', 50, 50
  )
  returning id into card_id_value;

  insert into public.bf_ranked_custom_requests(
    user_id, month, source, status, name, description, power, element, rarity, image_path, is_public, card_id
  )
  values(
    creator_id, date '1960-01-04', 'ranked', 'approved', 'Visibility Probe',
    'A test custom card.', 5, 'Air', 'rare', 'custom-cards/visibility-probe.webp', false, card_id_value
  )
  returning id into request_id_value;

  visibility := public.bf_custom_card_visibility(card_id_value);
  assert (visibility->>'can_manage')::boolean;
  assert not (visibility->>'is_public')::boolean;

  perform public.bf_set_custom_card_visibility(card_id_value, true);
  select catalog_id into catalog_id_value
  from public.bf_custom_public_card_details
  where request_id = request_id_value;
  assert catalog_id_value is not null;
  first_catalog_id := catalog_id_value;
  assert (
    select source_catalog_id = catalog_id_value and discovery_identity = 'animal:' || catalog_id_value::text
    from public.cards where id = card_id_value and owner_id = creator_id
  );
  assert (
    select not exclusive from public.bf_shared_defaults
    where identity = 'animal:' || catalog_id_value::text
  );

  bestiary_result := public.bf_bestiary('catalog', 20, 'custom', 'Visibility Probe', null, null, 0);
  assert jsonb_array_length(bestiary_result->'entries') = 1;

  perform public.bf_set_custom_card_visibility(card_id_value, false);
  visibility := public.bf_custom_card_visibility(card_id_value);
  assert not (visibility->>'is_public')::boolean;
  assert (
    select exclusive from public.bf_shared_defaults
    where identity = 'animal:' || catalog_id_value::text
  );
  bestiary_result := public.bf_bestiary('catalog', 20, 'custom', 'Visibility Probe', null, null, 0);
  assert jsonb_array_length(bestiary_result->'entries') = 0;
  bestiary_result := public.bf_bestiary('catalog', 20, 'animal', 'Visibility Probe', null, null, 0);
  assert jsonb_array_length(bestiary_result->'entries') = 0;
  assert not exists (
    select 1 from public.bf_crate_animal_pool where id = catalog_id_value
  );
  select is_public_custom, eligible into is_public_custom_value, eligible_value
  from public.bf_crate_exclusive_card_options where id = catalog_id_value;
  assert is_public_custom_value is false;
  assert eligible_value is false;

  perform public.bf_set_custom_card_visibility(card_id_value, true);
  select catalog_id into catalog_id_value
  from public.bf_custom_public_card_details
  where request_id = request_id_value;
  assert catalog_id_value = first_catalog_id;

  perform set_config('request.jwt.claim.sub', other_id::text, true);
  perform public.initialize_profile();
  visibility := public.bf_custom_card_visibility(card_id_value);
  assert not (visibility->>'can_manage')::boolean;
  begin
    perform public.bf_set_custom_card_visibility(card_id_value, false);
    raise exception 'A non-owner changed another creator’s custom card visibility';
  exception when raise_exception then
    assert sqlerrm like '%not in your collection%';
  end;

  raise notice 'PASS: creators can toggle approved custom cards between public and exclusive, public pools track the choice, and non-owners cannot change it.';
end
$test$;

rollback;
