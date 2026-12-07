begin;
do $$
begin
  if current_database() <> 'beast_fusion_test' then
    raise exception 'Disposable database required';
  end if;
end
$$;

do $test$
declare
  player_id uuid := gen_random_uuid();
  state_value jsonb;
  static_offer jsonb;
  legacy_state jsonb;
  legacy_offer jsonb;
  detailed_offer jsonb;
begin
  insert into auth.users(id, email, raw_user_meta_data)
  values (
    player_id,
    'lazy-shop-offers-' || player_id || '@game.test',
    jsonb_build_object('username', 'LazyShop' || left(player_id::text, 8))
  );
  perform set_config('request.jwt.claim.sub', player_id::text, true);
  perform public.initialize_profile();

  state_value := public.bf_economy_state_lite();
  if jsonb_array_length(state_value->'crates') <> (select count(*) from public.bf_crate_types) then
    raise exception 'Economy state should return one lightweight metadata row per crate';
  end if;

  select value into static_offer
  from jsonb_array_elements(state_value->'crates')
  where value->>'key' = 'wild';
  if static_offer is null
    or static_offer->>'name' is null
    or static_offer->>'cost' is null
    or jsonb_array_length(static_offer->'odds') <> 0 then
    raise exception 'Economy state should keep navigation metadata lightweight';
  end if;

  legacy_state := public.bf_economy_state();
  select value into legacy_offer
  from jsonb_array_elements(legacy_state->'crates')
  where value->>'key' = 'wild';
  if legacy_offer is null
    or jsonb_array_length(legacy_offer->'odds') <> 6 then
    raise exception 'Legacy economy state should retain complete offer odds';
  end if;

  detailed_offer := public.bf_shop_crate_offer('wild');
  if detailed_offer->>'key' <> 'wild'
    or jsonb_typeof(detailed_offer->'odds') <> 'array'
    or detailed_offer->>'available' is null then
    raise exception 'Selected Shop offer should return its personalized availability and odds';
  end if;

  begin
    perform public.bf_shop_crate_offer('unknown');
    raise exception 'Unknown crate was accepted';
  exception when raise_exception then
    if sqlerrm = 'Unknown crate was accepted' then raise; end if;
    if sqlerrm <> 'Unknown crate' then raise; end if;
  end;
end
$test$;

rollback;
