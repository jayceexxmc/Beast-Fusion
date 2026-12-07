begin;
set local lock_timeout = '5s';

-- Preserve the complete legacy payload for deployed web/mobile clients while
-- giving updated clients a lightweight snapshot plus one selected offer RPC.
create or replace function public.bf_economy_state_before_trading()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  result jsonb;
  items jsonb;
begin
  result := public.bf_economy_state_base();
  result := result || jsonb_build_object(
    'battle_streak',
    (
      select jsonb_build_object(
        'current', coalesce(s.current_streak, 0),
        'next_bonus', (coalesce(s.current_streak, 0) + 1) * 5
      )
      from (select auth.uid() as uid) u
      left join public.bf_arena_streaks s on s.user_id = u.uid
    )
  );

  select coalesce(
    jsonb_agg(
      e || jsonb_build_object(
        'fusion_cells', o.fusion_cells,
        'food', o.food,
        'crate_key', o.crate_key,
        'crate_name', o.crate_name,
        'crate_image_path', o.crate_image_path,
        'crate_closed_image_path', o.crate_closed_image_path,
        'crate_open_image_path', o.crate_open_image_path,
        'crate_pack_closed_image_path', o.crate_pack_closed_image_path,
        'crate_pack_open_image_path', o.crate_pack_open_image_path,
        'bonus_coins', o.bonus_coins,
        'bonus_copy_card_id', o.bonus_copy_card_id,
        'variant', o.variant,
        'reward_source', o.reward_source,
        'bonus_rewards', o.bonus_rewards
      )
    ),
    '[]'::jsonb
  )
  into items
  from jsonb_array_elements(result->'openings') e
  join public.bf_crate_openings o on o.id = (e->>'id')::uuid;

  return result || jsonb_build_object(
    'crates', (
      select jsonb_agg(
        public.bf_crate_config(key)
        order by (key = 'mythic_plus'), name, key
      )
      from public.bf_crate_types
    ),
    'openings', items,
    'fusion_cells', coalesce(
      (select fusion_cells from public.bf_care_wallets where user_id = auth.uid()),
      0
    ),
    'crate', public.bf_crate_config('wild')
  );
end
$function$;

create or replace function public.bf_economy_state_lite()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  result jsonb;
  items jsonb;
  offers jsonb;
  visible_inventory jsonb;
  visible_openings jsonb;
  crate_preload_counts jsonb;
  opening_row record;
  active_until timestamptz;
begin
  if uid is null then
    raise exception 'Sign in to use the coin wallet';
  end if;
  if coalesce(current_setting('bf.defer_crate_state', true), '') = uid::text then
    return '{}'::jsonb;
  end if;

  result := public.bf_economy_state_base();
  result := result || jsonb_build_object(
    'battle_streak',
    (
      select jsonb_build_object(
        'current', coalesce(s.current_streak, 0),
        'next_bonus', (coalesce(s.current_streak, 0) + 1) * 5
      )
      from (select uid) u
      left join public.bf_arena_streaks s on s.user_id = u.uid
    )
  );

  select coalesce(
    jsonb_agg(
      e || jsonb_build_object(
        'fusion_cells', o.fusion_cells,
        'food', o.food,
        'crate_key', o.crate_key,
        'crate_name', o.crate_name,
        'crate_image_path', o.crate_image_path,
        'crate_closed_image_path', o.crate_closed_image_path,
        'crate_open_image_path', o.crate_open_image_path,
        'crate_pack_closed_image_path', o.crate_pack_closed_image_path,
        'crate_pack_open_image_path', o.crate_pack_open_image_path,
        'bonus_coins', o.bonus_coins,
        'bonus_copy_card_id', o.bonus_copy_card_id,
        'variant', o.variant,
        'reward_source', o.reward_source,
        'bonus_rewards', o.bonus_rewards
      )
    ),
    '[]'::jsonb
  )
  into items
  from jsonb_array_elements(result->'openings') e
  join public.bf_crate_openings o on o.id = (e->>'id')::uuid;
  result := result || jsonb_build_object('openings', items);

  select max(expires_at)
  into active_until
  from public.bf_supporter_entitlements
  where user_id = uid and expires_at > clock_timestamp();
  if active_until is not null then
    result := jsonb_set(
      result,
      '{hourly,amount}',
      to_jsonb((result#>>'{hourly,amount}')::integer * 2),
      true
    );
    result := jsonb_set(
      result,
      '{daily,amount}',
      to_jsonb((result#>>'{daily,amount}')::integer * 2),
      true
    );
  end if;

  select coalesce(jsonb_object_agg(crate_key, quantity), '{}'::jsonb)
  into visible_inventory
  from public.bf_crate_inventory
  where user_id = uid and quantity > 0;
  result := result || jsonb_build_object(
    'crate_inventory', visible_inventory,
    'crate_purchase_bonus', jsonb_build_object('buy', 10, 'free', 1),
    'pet_pills', coalesce(
      (select pet_pills from public.bf_care_wallets where user_id = uid),
      0
    ),
    'fusion_cells', coalesce(
      (select fusion_cells from public.bf_care_wallets where user_id = uid),
      0
    )
  );

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'key', c.key,
        'name', c.name,
        'cost', coalesce(c.fixed_cost, ceil(r.crate_cost * c.cost_multiplier)::integer),
        'card_count', c.card_count,
        'catalog_size', 0,
        'element', c.element,
        'available', c.enabled,
        'unavailable_reason', case when c.enabled then null else 'This crate is not available right now.' end,
        'enabled', c.enabled,
        'reward_only', c.key = 'mythic_plus',
        'fusion_only', c.fusion_only,
        'odds', '[]'::jsonb,
        'new_rarity_odds', '[]'::jsonb,
        'duplicate_rarity_odds', '[]'::jsonb,
        'fusion_cell_chance', c.fusion_cell_chance,
        'bonus_copy_chance', c.bonus_copy_chance,
        'duplicate_chance', c.duplicate_chance,
        'new_card_chance', 100 - c.duplicate_chance,
        'guaranteed_new_cards', c.guaranteed_new_cards,
        'guaranteed_duplicate_cards', c.guaranteed_duplicate_cards,
        'food_min', c.food_min,
        'food_max', c.food_max,
        'coins_min', c.coins_min,
        'coins_max', c.coins_max,
        'bonus_drops', coalesce(c.bonus_drops, '[]'::jsonb),
        'image_path', c.closed_image_path,
        'closed_image_path', c.closed_image_path,
        'open_image_path', c.open_image_path,
        'pack_closed_image_path', c.pack_closed_image_path,
        'pack_open_image_path', c.pack_open_image_path
      )
      order by (c.key = 'mythic_plus'), c.name, c.key
    ),
    '[]'::jsonb
  )
  into offers
  from public.bf_crate_types c
  cross join public.bf_economy_rules r;
  result := result || jsonb_build_object('crates', offers);

  visible_inventory := coalesce(result->'crate_inventory', '{}'::jsonb);
  for opening_row in
    select crate_key, count(*)::integer as queued
    from public.bf_crate_opening_preloads
    where user_id = uid
    group by crate_key
  loop
    visible_inventory := jsonb_set(
      visible_inventory,
      array[opening_row.crate_key],
      to_jsonb(coalesce((visible_inventory->>opening_row.crate_key)::integer, 0) + opening_row.queued),
      true
    );
  end loop;
  result := jsonb_set(result, '{crate_inventory}', visible_inventory, true);

  if jsonb_typeof(result->'openings') = 'array' then
    select coalesce(jsonb_agg(item.value order by item.ordinality), '[]'::jsonb)
    into visible_openings
    from jsonb_array_elements(result->'openings') with ordinality as item(value, ordinality)
    where not exists (
      select 1
      from public.bf_crate_opening_preloads preload
      where preload.user_id = uid
        and preload.opening->>'id' = item.value->>'id'
    );
    result := jsonb_set(result, '{openings}', visible_openings, true);
  end if;

  select coalesce(jsonb_object_agg(counts.crate_key, counts.queued), '{}'::jsonb)
  into crate_preload_counts
  from (
    select crate_key, count(*)::integer as queued
    from public.bf_crate_opening_preloads
    where user_id = uid
    group by crate_key
  ) counts;
  result := jsonb_set(result, '{crate_preload_counts}', crate_preload_counts, true);

  return result;
end
$function$;

revoke all on function public.bf_economy_state_lite() from public, anon;
grant execute on function public.bf_economy_state_lite() to authenticated;

notify pgrst, 'reload schema';
commit;
