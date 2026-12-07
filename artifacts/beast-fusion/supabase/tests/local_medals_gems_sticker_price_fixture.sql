\set ON_ERROR_STOP on
insert into public.bf_cosmetic_catalog(key, kind, name, symbol, exclusive)
values ('shop-migration-fixture-sticker-830', 'sticker', 'Migration sticker fixture', 'S', false)
on conflict (key) do nothing;

do $fixture$
declare
  v_start timestamptz := public.bf_medals_gems_shop_rotation_start(clock_timestamp());
  v_offers jsonb;
  v_sticker public.bf_cosmetic_catalog;
begin
  perform public.bf_medals_gems_shop_ensure_rotation(clock_timestamp());
  select * into v_sticker
  from public.bf_cosmetic_catalog
  where key = 'shop-migration-fixture-sticker-830' and kind = 'sticker';
  if v_sticker.key is null then
    raise exception 'Sticker fixture was not available in the disposable catalog.';
  end if;

  select jsonb_agg(
    case when item.ordinality = 20 then jsonb_build_object(
      'slot', 20,
      'kind', v_sticker.kind,
      'key', v_sticker.key,
      'name', v_sticker.name,
      'symbol', v_sticker.symbol,
      'animated', public.bf_medals_gems_shop_is_animated(v_sticker.kind, v_sticker.key),
      'medals_price', 500,
      'gems_price', 100
    ) else item.offer end
    order by item.ordinality
  )
  into v_offers
  from public.bf_medals_gems_shop_rotations rotation
  cross join lateral jsonb_array_elements(rotation.offers) with ordinality as item(offer, ordinality)
  where rotation.rotation_start = v_start;

  if v_offers is null or jsonb_array_length(v_offers) <> 20 then
    raise exception 'Expected the existing active rotation before sticker repricing.';
  end if;
  update public.bf_medals_gems_shop_rotations
  set offers = v_offers
  where rotation_start = v_start;
end
$fixture$;
