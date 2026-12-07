do $$
declare
  uid uuid := 'f6930000-0000-4000-8000-000000000001';
  parent_a uuid;
  parent_b uuid;
begin
  insert into auth.users(id, email, raw_user_meta_data)
  values (uid, 'fusion-bonus-before@example.test', jsonb_build_object('username', 'FusionBonusBefore'))
  on conflict (id) do nothing;
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform public.initialize_profile();
  insert into public.bf_care_wallets(user_id, fusion_cells)
  values (uid, 5)
  on conflict (user_id) do update set fusion_cells = excluded.fusion_cells;

  insert into public.cards(owner_id, name, element, power, category, rarity, copies, discovery_identity)
  values
    (uid, 'Pre-migration Fusion Parent A', 'Air', 2, 'Animal', 'common', 5, 'fusion-bonus-pre-a'),
    (uid, 'Pre-migration Fusion Parent B', 'Water', 3, 'Animal', 'common', 5, 'fusion-bonus-pre-b');

  select id into parent_a from public.cards
  where owner_id = uid and discovery_identity = 'fusion-bonus-pre-a';
  select id into parent_b from public.cards
  where owner_id = uid and discovery_identity = 'fusion-bonus-pre-b';

  insert into public.cards(owner_id, name, element, power, category, rarity, recipe, fusion_duplicate_confirmed)
  values (
    uid,
    'Pre-migration Fusion Bonus Fixture',
    'Air',
    5,
    'Fusion',
    'common',
    jsonb_build_object('parents', to_jsonb(array[parent_a, parent_b])),
    true
  );
end
$$;
