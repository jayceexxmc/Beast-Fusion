begin;

do $$
declare
  crate_key text;
  card_id uuid;
  card_name text;
  card_element text;
  card_rarity text;
  card_power integer;
  catalog jsonb;
  crate_entry jsonb;
  card_entry jsonb;
  card_count integer;
begin
  select crate.key, option.id, option.name, option.element, option.rarity, option.power
  into crate_key, card_id, card_name, card_element, card_rarity, card_power
  from public.bf_crate_types crate
  cross join public.bf_crate_exclusive_card_options option
  where crate.enabled
    and crate.key <> 'fusion'
    and not crate.fusion_only
    and option.exclusive
    and option.eligible
    and (crate.element is null or option.element = crate.element)
    and (
      crate.rarity_weights is null
      or coalesce(crate.rarity_weights[
        array_position(array['common','uncommon','rare','epic','mythical','legendary'], option.rarity)
      ], 0) > 0
    )
    and (
      not option.is_public_custom
      or auth.uid() is null
      or not exists (
        select 1 from public.bf_custom_reward_preferences preference
        where preference.user_id = auth.uid()
          and preference.exclude_public_custom_cards
      )
    )
  order by crate.key, option.name, option.id
  limit 1;

  catalog := public.bf_crate_exclusive_catalog();
  if jsonb_typeof(catalog) <> 'array' then
    raise exception 'Exclusive crate catalog must return an array';
  end if;

  if card_id is null then
    raise notice 'No active exclusive card fits an enabled crate; verified the empty catalog response.';
    return;
  end if;

  update public.bf_crate_types
  set exclusive_card_ids = array[card_id]
  where key = crate_key;

  catalog := public.bf_crate_exclusive_catalog();
  select entry.value into crate_entry
  from jsonb_array_elements(catalog) as entry(value)
  where entry.value->>'key' = crate_key;
  if crate_entry is null then
    raise exception 'Configured crate % is missing from the public exclusive catalog', crate_key;
  end if;

  select count(*) into card_count
  from jsonb_array_elements(crate_entry->'cards') as item(value);
  if card_count <> 1 then
    raise exception 'Expected exactly one selected exclusive card for crate %, found %', crate_key, card_count;
  end if;

  select item.value into card_entry
  from jsonb_array_elements(crate_entry->'cards') as item(value);
  if card_entry->>'id' <> card_id::text
    or card_entry->>'name' <> card_name
    or card_entry->>'type' <> 'card'
    or card_entry->>'element' <> card_element
    or card_entry->>'rarity' <> card_rarity
    or (card_entry->>'power')::integer <> card_power then
    raise exception 'Public exclusive card details do not match the selected catalog card';
  end if;
end
$$;

rollback;
