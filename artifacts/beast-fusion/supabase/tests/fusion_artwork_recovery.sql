\set ON_ERROR_STOP on
\if :{?allow_rollback_test}
\else
\echo 'Refusing to run without -v allow_rollback_test=on; this test uses a transaction and rolls it back.'
\quit 3
\endif
begin;
do $$
declare
  u uuid := gen_random_uuid();
  parent_a uuid;
  parent_b uuid;
  created jsonb;
  art_path text;
  art_card_id uuid;
  no_art_card_id uuid;
begin
  insert into auth.users(id, email, raw_user_meta_data)
  values (u, 'fusion-recovery-' || u || '@game.test', jsonb_build_object('username', 'FusionRecoveryTest'));
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('bf.golden_roll_suppressed', 'on', true);
  perform public.initialize_profile();

  insert into public.cards(owner_id, name, element, power, category, copies, discovery_identity)
  values (u, 'Recovery Parent A', 'Air', 2, 'Animal', 3, 'fusion-recovery:' || gen_random_uuid())
  returning id into parent_a;
  insert into public.cards(owner_id, name, element, power, category, copies, discovery_identity)
  values (u, 'Recovery Parent B', 'Water', 3, 'Animal', 3, 'fusion-recovery:' || gen_random_uuid())
  returning id into parent_b;
  insert into public.bf_care_wallets(user_id, fusion_cells)
  values (u, 5)
  on conflict (user_id) do update set fusion_cells = 5;
  insert into public.bf_wallets(user_id, balance)
  values (u, 10000)
  on conflict (user_id) do update set balance = 10000;

  art_path := u::text || '/fusions/' || gen_random_uuid()::text || '.jpg';
  insert into storage.objects(bucket_id, name, owner_id, metadata)
  values ('card-art', art_path, u::text, '{"mimetype":"image/jpeg","size":512}');

  created := public.bf_fusion_create(
    'Generated-Art Recovery Test', 'Air', null, 0, array[parent_a, parent_b], art_path, false
  );
  art_card_id := (created->'card'->>'id')::uuid;
  assert (created->'card'->>'artwork_recovery_excluded')::boolean,
    'a Fusion created with an artwork path must be excluded from recovery';

  update public.cards
  set image_path = null
  where id = art_card_id and owner_id = u;
  assert (select artwork_recovery_excluded from public.cards where id = art_card_id),
    'removing or moving the source path must not make an art-requested Fusion reappear';

  created := public.bf_fusion_create(
    'No-Art Recovery Test', 'Air', null, 0, array[parent_a, parent_b], null, true
  );
  no_art_card_id := (created->'card'->>'id')::uuid;
  assert not (created->'card'->>'artwork_recovery_excluded')::boolean,
    'a Fusion created without artwork must remain eligible for recovery';

  update public.cards
  set shared_image_path = 'fusion-founders/recovery-test.jpg'
  where id = no_art_card_id and owner_id = u;
  assert (select artwork_recovery_excluded from public.cards where id = no_art_card_id),
    'attaching shared artwork must permanently exclude the Fusion from recovery';
end
$$;
rollback;
