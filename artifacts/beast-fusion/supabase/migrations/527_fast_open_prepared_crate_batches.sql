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
  result := public.bf_economy_state_before_preloads();
  if uid is null
    or coalesce(current_setting('bf.defer_crate_state', true), '') = uid::text
    or jsonb_typeof(result) <> 'object' then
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

create or replace function public.bf_open_preloaded_crate_batch(
  p_request uuid,
  p_quantity integer,
  p_crate text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  prepared_count integer;
begin
  if uid is null then
    raise exception 'Sign in to open crates';
  end if;
  if p_request is null or p_quantity not between 2 and 11 then
    raise exception 'Choose 2 to 11 prepared crates';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('economy:' || uid, 0));

  if exists (
    select 1
    from public.bf_crate_inventory_opens
    where user_id = uid
      and request_id = p_request
  ) then
    return public.bf_open_crate_inventory(p_request, p_quantity, p_crate);
  end if;

  select count(*)::integer
  into prepared_count
  from public.bf_crate_opening_preloads
  where user_id = uid
    and crate_key = p_crate;

  if coalesce(prepared_count, 0) < p_quantity then
    raise exception 'Not enough prepared crate rewards'
      using errcode = 'P0001';
  end if;

  return public.bf_open_crate_inventory(p_request, p_quantity, p_crate);
end
$$;

revoke all on function public.bf_open_preloaded_crate_batch(uuid, integer, text) from public, anon;
grant execute on function public.bf_open_preloaded_crate_batch(uuid, integer, text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
