begin;

create or replace function public.bf_economy_state()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  result jsonb;
  crate_preload_counts jsonb;
  visible_inventory jsonb;
  visible_openings jsonb;
  opening_row record;
begin
  -- Inventory opening returns a compact receipt and refreshes the full economy
  -- state after commit. Do not build the expensive shop/catalog snapshot inside
  -- the crate reward transaction when that caller explicitly defers it.
  if uid is not null
    and coalesce(current_setting('bf.defer_crate_state', true), '') = uid::text then
    return '{}'::jsonb;
  end if;

  result := public.bf_economy_state_before_preloads();
  if uid is null or jsonb_typeof(result) <> 'object' then
    return result;
  end if;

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

notify pgrst, 'reload schema';
commit;
