do $$
declare
  cfg jsonb;
  eligible integer;
  crate public.bf_crate_types;
  variant_trigger text;
begin
  select * into crate from public.bf_crate_types where key='variant_pack';
  assert found, 'Variant Pack must be present in the crate catalog';
  assert crate.name='Variant Pack', 'Variant Pack must use its catalog name';
  assert crate.fixed_cost=1000, 'Variant Pack must cost 1,000 coins';
  assert crate.card_count=0, 'Variant Pack must not draw animal cards';
  assert crate.food_min=10 and crate.food_max=25, 'Variant Pack must grant 10–25 food';
  assert crate.fusion_cell_chance=3, 'Variant Pack must have a 3% Fusion Cell chance';

  select count(*)::integer into eligible
  from public.bf_crate_variant_pool pool
  join public.bf_card_variants variant on variant.id=pool.id
  where not variant.exclusive
    and variant.raid_event_id is null
    and variant.room_raid_template_id is null
    and not variant.ranked_prize;

  cfg:=public.bf_crate_config('variant_pack');
  assert (cfg->>'card_count')::integer=0, 'Variant Pack config must remain cardless';
  assert (cfg->>'cost')::integer=1000, 'Variant Pack config must report the catalog price';
  assert (cfg->>'catalog_size')::integer=eligible, 'Variant Pack availability must use its eligible variant pool';
  assert (cfg->>'available')::boolean=(crate.enabled and eligible>0),
    'Variant Pack must only be available while enabled variants exist';
  assert (cfg->>'fusion_cell_chance')::integer=3, 'Variant Pack config must report the Fusion Cell odds';

  variant_trigger:=pg_get_functiondef('public.bf_crate_variant_drop()'::regprocedure);
  assert position('new.crate_key<>''variant_pack'' and public.bf_random_int(50)<>0' in variant_trigger)>0,
    'Variant Pack must bypass the standard 2% variant roll';
  assert position('No eligible non-exclusive variants are available right now.' in variant_trigger)>0,
    'Variant Pack openings must fail safely if the eligible pool disappears';
end
$$;
