begin;

do $test$
declare
  v_user uuid := '73500000-0000-0000-0000-000000000001';
  v_request uuid := '73500000-0000-0000-0000-000000000002';
  v_catalog_id uuid;
  v_card_id uuid;
  v_ability text;
  v_result jsonb;
begin
  insert into auth.users(id, email, raw_user_meta_data)
  values (v_user, 'fakimal-elements@game.test', '{"username":"Fakimal Elements"}');
  insert into public.bf_admin_users(user_id) values (v_user);
  perform set_config('request.jwt.claim.sub', v_user::text, true);

  select ability.id into v_ability
  from public.bf_complex_ability_catalog ability
  where not exists (
    select 1 from public.bf_fakimal_catalog fakimal
    where fakimal.complex_ability_id = ability.id
  )
  order by ability.id
  limit 1;
  if v_ability is null then
    raise exception 'The test needs one unassigned Fakimal ability';
  end if;

  v_result := public.bf_admin_fakimal_catalog('create', jsonb_build_object(
    'name', 'Three Element Test',
    'element', 'Air',
    'secondary_element', 'Water',
    'tertiary_element', 'Earth',
    'power', 4,
    'rarity', 'common',
    'complex_ability_id', v_ability,
    'request_id', v_request
  ));
  v_catalog_id := (v_result->>'id')::uuid;
  if v_result->>'secondary_element' is distinct from 'Water'
    or v_result->>'tertiary_element' is distinct from 'Earth' then
    raise exception 'Fakimal create did not retain the selected three elements: %', v_result;
  end if;

  insert into public.cards(owner_id, name, element, power, category, rarity, copies, fakimal_catalog_id)
  values (v_user, 'Three Element Test', 'Air', 4, 'Fakimal', 'common', 1, v_catalog_id)
  returning id into v_card_id;
  if not exists (
    select 1 from public.cards
    where id = v_card_id and secondary_element = 'Water' and tertiary_element = 'Earth'
  ) then
    raise exception 'A newly awarded Fakimal card did not inherit all catalog elements';
  end if;
  if not public.bf_card_matches(
    jsonb_build_object('element', 'Air', 'secondary_element', 'Water', 'tertiary_element', 'Earth'),
    'Earth'
  ) then
    raise exception 'Tertiary Fakimal element is not recognized by element matching';
  end if;

  v_result := public.bf_admin_fakimal_catalog('update', jsonb_build_object(
    'id', v_catalog_id,
    'secondary_element', 'Earth',
    'tertiary_element', ''
  ));
  if v_result->>'secondary_element' is distinct from 'Earth' or v_result->>'tertiary_element' is not null then
    raise exception 'Fakimal edit did not save the new element selection: %', v_result;
  end if;
  if not exists (
    select 1 from public.cards
    where id = v_card_id and secondary_element = 'Earth' and tertiary_element is null
  ) then
    raise exception 'Existing owned Fakimal cards did not receive catalog element changes';
  end if;

  begin
    perform public.bf_admin_fakimal_catalog('update', jsonb_build_object(
      'id', v_catalog_id,
      'secondary_element', 'Air'
    ));
    raise exception 'A repeated Fakimal element should have been rejected';
  exception when others then
    if sqlerrm = 'A repeated Fakimal element should have been rejected' then raise; end if;
  end;
end
$test$;

rollback;
