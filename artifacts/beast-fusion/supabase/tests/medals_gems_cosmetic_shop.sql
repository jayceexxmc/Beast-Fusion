\set ON_ERROR_STOP on
begin;
do $$begin
  if current_database() <> 'beast_fusion_test' then
    raise exception 'Medals / Gems Shop tests may only run in the disposable test database';
  end if;
end$$;

do $test$
declare
  v_user uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_now timestamptz := clock_timestamp();
  v_start timestamptz;
  v_state jsonb;
  v_other_state jsonb;
  v_offers jsonb;
  v_result jsonb;
  v_retry jsonb;
  v_rejected boolean;
  v_medals bigint;
  v_gems bigint;
  v_first_item uuid;
begin
  insert into auth.users(id, email, raw_user_meta_data) values
    (v_user, 'medals-gems-shop@game.test', '{"username":"MedalsGemsShopQA"}'),
    (v_other, 'medals-gems-shop-other@game.test', '{"username":"MedalsGemsShopOtherQA"}');
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  perform public.initialize_profile();

  -- The eight-hour boundary is fixed to UTC epoch buckets, not local timezone.
  assert public.bf_medals_gems_shop_rotation_start('1970-01-01 07:59:59.999999+00'::timestamptz)
    = '1970-01-01 00:00:00+00'::timestamptz;
  assert public.bf_medals_gems_shop_rotation_start('1970-01-01 08:00:00+00'::timestamptz)
    = '1970-01-01 08:00:00+00'::timestamptz;

  v_state := public.bf_medals_gems_shop_state();
  v_start := (v_state->>'rotation_start')::timestamptz;
  assert jsonb_array_length(v_state->'offers') = 20;
  assert (v_state->>'next_at')::timestamptz = v_start + interval '8 hours';
  assert (v_state->>'server_now')::timestamptz >= v_start
    and (v_state->>'server_now')::timestamptz < v_start + interval '8 hours';
  assert (
    select count(distinct item->>'key') = 20
    from jsonb_array_elements(v_state->'offers') item
  ), 'A rotation must contain 20 unique cosmetics.';
  assert not exists (
    select 1
    from jsonb_array_elements(v_state->'offers') item
    left join public.bf_cosmetic_catalog c on c.key = item->>'key'
    where c.key is null or c.exclusive or c.key in ('outline-black', 'outline-white')
  ), 'A rotation must exclude missing, exclusive, and free-outline cosmetics.';
  assert exists (
    select 1
    from jsonb_array_elements(v_state->'offers') item
    where item->>'kind' = 'sticker'
      and (item->>'medals_price')::integer = 100
      and (item->>'gems_price')::integer = 25
  ), 'The active rotation must immediately reprice stickers.';

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform public.initialize_profile();
  v_other_state := public.bf_medals_gems_shop_state();
  assert v_other_state->>'rotation_start' = v_state->>'rotation_start';
  assert v_other_state->'offers' = v_state->'offers',
    'All players must see the same shared rotation.';

  perform set_config('request.jwt.claim.sub', v_user::text, true);
  insert into public.bf_cosmetic_catalog(key, kind, name, symbol, exclusive) values
    ('galaxy', 'border', 'Static shop test', 'g', false),
    ('aurora', 'border', 'Animated shop test', 'a', false),
    ('mg-shop-sticker', 'sticker', 'Sticker shop test', 's', false)
  on conflict (key) do nothing;

  -- Pin known static and animated offers for deterministic price and purchase tests.
  with remaining as (
    select row_number() over (order by c.key)::integer as ordinal, c.kind, c.key, c.name, c.symbol
    from public.bf_cosmetic_catalog c
    where c.key not in ('galaxy', 'aurora', 'mg-shop-sticker', 'outline-black', 'outline-white')
      and not coalesce(c.exclusive, false)
    order by c.key
    limit 17
  ), selected as (
    select 1::integer as slot, c.kind, c.key, c.name, c.symbol
    from public.bf_cosmetic_catalog c where c.key = 'galaxy' and c.kind = 'border'
    union all
    select 2::integer, c.kind, c.key, c.name, c.symbol
    from public.bf_cosmetic_catalog c where c.key = 'aurora' and c.kind = 'border'
    union all
    select 3::integer, c.kind, c.key, c.name, c.symbol
    from public.bf_cosmetic_catalog c where c.key = 'mg-shop-sticker' and c.kind = 'sticker'
    union all
    select ordinal + 3, kind, key, name, symbol from remaining
  )
  select jsonb_agg(jsonb_build_object(
    'slot', slot,
    'kind', kind,
    'key', key,
    'name', name,
    'symbol', symbol,
    'animated', public.bf_medals_gems_shop_is_animated(kind, key),
    'medals_price', (public.bf_medals_gems_shop_prices(kind, public.bf_medals_gems_shop_is_animated(kind, key))->>'medals_price')::integer,
    'gems_price', (public.bf_medals_gems_shop_prices(kind, public.bf_medals_gems_shop_is_animated(kind, key))->>'gems_price')::integer
  ) order by slot)
  into v_offers
  from selected;
  assert jsonb_array_length(v_offers) = 20, 'The deterministic test rotation requires at least 17 other cosmetics.';
  update public.bf_medals_gems_shop_rotations set offers = v_offers where rotation_start = v_start;

  insert into public.bf_care_decathlon_medals(user_id, balance) values (v_user, 5000)
  on conflict (user_id) do update set balance = excluded.balance;
  insert into public.bf_trophy_wars_gems(user_id, balance) values (v_user, 1000)
  on conflict (user_id) do update set balance = excluded.balance;

  v_result := public.bf_medals_gems_shop_buy(
    'a0010000-0000-0000-0000-000000000001', v_start, 1, 'medals'
  );
  assert (v_result->>'amount')::bigint = 500;
  assert v_result->'offer'->>'animated' = 'false';
  assert (v_result->>'medals_balance')::bigint = 4500;
  v_first_item := (v_result->>'item_id')::uuid;

  v_retry := public.bf_medals_gems_shop_buy(
    'a0010000-0000-0000-0000-000000000001', v_start, 1, 'medals'
  );
  assert (v_retry->>'already_applied')::boolean;
  assert v_retry->>'item_id' = v_first_item::text;
  assert (select count(*) = 1 from public.bf_medals_gems_shop_purchases
    where user_id = v_user and request_id = 'a0010000-0000-0000-0000-000000000001');
  assert (select count(*) = 1 from public.bf_cosmetic_items
    where user_id = v_user and source_shop_purchase = 'a0010000-0000-0000-0000-000000000001');

  v_rejected := false;
  begin
    perform public.bf_medals_gems_shop_buy(
      'a0010000-0000-0000-0000-000000000001', v_start, 1, 'gems'
    );
  exception when sqlstate 'P0001' then
    v_rejected := true;
  end;
  assert v_rejected, 'A receipt must not be reusable for a different currency.';

  v_result := public.bf_medals_gems_shop_buy(
    'a0010000-0000-0000-0000-000000000002', v_start, 2, 'gems'
  );
  assert (v_result->>'amount')::bigint = 500;
  assert v_result->'offer'->>'animated' = 'true';
  assert (v_result->>'gems_balance')::bigint = 500;

  -- A new request may buy the same cosmetic again; it is a new owned copy.
  v_result := public.bf_medals_gems_shop_buy(
    'a0010000-0000-0000-0000-000000000003', v_start, 1, 'medals'
  );
  assert (v_result->>'medals_balance')::bigint = 4000;
  assert (select count(*) = 2 from public.bf_cosmetic_items
    where user_id = v_user and key = 'galaxy' and source_shop_purchase is not null);

  v_result := public.bf_medals_gems_shop_buy(
    'a0010000-0000-0000-0000-000000000004', v_start, 3, 'medals'
  );
  assert (v_result->>'amount')::bigint = 100;
  assert (v_result->'offer'->>'kind') = 'sticker';
  assert (v_result->>'medals_balance')::bigint = 3900;
  v_result := public.bf_medals_gems_shop_buy(
    'a0010000-0000-0000-0000-000000000005', v_start, 3, 'gems'
  );
  assert (v_result->>'amount')::bigint = 25;
  assert (v_result->>'gems_balance')::bigint = 475;
  assert (select count(*) = 2 from public.bf_cosmetic_items
    where user_id = v_user and key = 'mg-shop-sticker' and source_shop_purchase is not null);

  update public.bf_care_decathlon_medals set balance = 100 where user_id = v_user;
  v_rejected := false;
  begin
    perform public.bf_medals_gems_shop_buy(
      'a0010000-0000-0000-0000-000000000006', v_start, 2, 'medals'
    );
  exception when sqlstate 'P0001' then
    v_rejected := true;
  end;
  assert v_rejected, 'A purchase must fail when its balance is insufficient.';
  select balance into v_medals from public.bf_care_decathlon_medals where user_id = v_user;
  assert v_medals = 100, 'A rejected purchase must not debit medals.';
  assert not exists (select 1 from public.bf_medals_gems_shop_purchases
    where user_id = v_user and request_id = 'a0010000-0000-0000-0000-000000000006');

  v_rejected := false;
  begin
    perform public.bf_medals_gems_shop_buy(
      'a0010000-0000-0000-0000-000000000007', v_start - interval '8 hours', 1, 'medals'
    );
  exception when sqlstate 'P0001' then
    v_rejected := true;
  end;
  assert v_rejected, 'An expired offer must not be purchased.';
  select balance into v_medals from public.bf_care_decathlon_medals where user_id = v_user;
  select balance into v_gems from public.bf_trophy_wars_gems where user_id = v_user;
  assert v_medals = 100 and v_gems = 475, 'Failed purchases must leave both balances unchanged.';

  raise notice 'PASS shared 20-item rotation, 8-hour timing, static/animated/sticker prices, both currencies, retry safety, repeat buys, stale offers, and insufficient funds.';
end
$test$;
rollback;
