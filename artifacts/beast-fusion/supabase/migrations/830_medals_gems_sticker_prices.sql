begin;
set local lock_timeout = '5s';

create or replace function public.bf_medals_gems_shop_prices(p_kind text, p_animated boolean)
returns jsonb
language sql
immutable
strict
set search_path = public, pg_temp
as $function$
  select jsonb_build_object(
    'medals_price', case when p_kind = 'sticker' then 100 when p_animated then 2000 else 500 end,
    'gems_price', case when p_kind = 'sticker' then 25 when p_animated then 500 else 100 end
  );
$function$;
revoke all on function public.bf_medals_gems_shop_prices(text, boolean) from public, anon, authenticated;

create or replace function public.bf_medals_gems_shop_ensure_rotation(p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_start timestamptz := public.bf_medals_gems_shop_rotation_start(p_now);
  v_offers jsonb;
begin
  select offers into v_offers
  from public.bf_medals_gems_shop_rotations
  where rotation_start = v_start;

  if v_offers is null then
    perform pg_advisory_xact_lock(hashtextextended('bf:medals-gems-shop:' || v_start::text, 0));
    select offers into v_offers
    from public.bf_medals_gems_shop_rotations
    where rotation_start = v_start;
    if v_offers is null then
      with picked as (
        select c.kind, c.key, c.name, c.symbol, random() as shuffle
        from public.bf_cosmetic_catalog c
        where not coalesce(c.exclusive, false)
          and c.key not in ('outline-black', 'outline-white')
        order by shuffle, c.key
        limit 20
      ), numbered as (
        select row_number() over (order by shuffle, key)::integer as slot,
          kind, key, name, symbol,
          public.bf_medals_gems_shop_is_animated(kind, key) as animated
        from picked
      ), priced as (
        select numbered.*,
          public.bf_medals_gems_shop_prices(kind, animated) as prices
        from numbered
      )
      select coalesce(jsonb_agg(jsonb_build_object(
        'slot', slot,
        'kind', kind,
        'key', key,
        'name', name,
        'symbol', symbol,
        'animated', animated,
        'medals_price', (prices ->> 'medals_price')::integer,
        'gems_price', (prices ->> 'gems_price')::integer
      ) order by slot), '[]'::jsonb)
      into v_offers
      from priced;

      if jsonb_array_length(v_offers) <> 20 then
        raise exception using errcode = 'P0001',
          message = 'The rotating cosmetic shop does not have enough eligible items yet.';
      end if;

      insert into public.bf_medals_gems_shop_rotations(rotation_start, offers)
      values (v_start, v_offers)
      on conflict (rotation_start) do nothing;
      select offers into v_offers
      from public.bf_medals_gems_shop_rotations
      where rotation_start = v_start;
    end if;
  end if;
  return v_offers;
end
$function$;
revoke all on function public.bf_medals_gems_shop_ensure_rotation(timestamptz) from public, anon, authenticated;

-- Reprice stickers already listed in the active rotation. Receipts for completed purchases stay unchanged.
update public.bf_medals_gems_shop_rotations rotation
set offers = (
  select jsonb_agg(
    case
      when offer ->> 'kind' = 'sticker' then
        jsonb_set(jsonb_set(offer, '{medals_price}', '100'::jsonb), '{gems_price}', '25'::jsonb)
      else offer
    end
    order by item.ordinality
  )
  from jsonb_array_elements(rotation.offers) with ordinality as item(offer, ordinality)
)
where rotation.rotation_start = public.bf_medals_gems_shop_rotation_start(clock_timestamp())
  and exists (
    select 1
    from jsonb_array_elements(rotation.offers) offer
    where offer ->> 'kind' = 'sticker'
  );

notify pgrst, 'reload schema';
commit;
