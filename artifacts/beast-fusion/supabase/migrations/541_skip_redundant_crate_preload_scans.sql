begin;

create or replace function public.bf_preload_next_purchased_crate(
  p_preferred_crate text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  is_guest boolean;
  last_active timestamptz;
  selected_crate text;
  queued integer;
  internal_request uuid;
  result jsonb;
  opening jsonb;
  escrow public.bf_crate_pre_purchase_preloads;
  previous_seed text;
  previous_counter text;
  has_more boolean := false;
begin
  if uid is null then
    raise exception 'Sign in to prepare purchased crates';
  end if;

  select coalesce(u.is_anonymous, false)
  into is_guest
  from auth.users u
  where u.id = uid;
  if not found or is_guest then
    return jsonb_build_object('prepared', false, 'has_more', false, 'skipped', 'guest');
  end if;

  select activity.last_active_at
  into last_active
  from public.bf_crate_preload_activity activity
  where activity.user_id = uid;
  if not found or last_active < clock_timestamp() - interval '24 hours' then
    return jsonb_build_object('prepared', false, 'has_more', false, 'skipped', 'inactive');
  end if;

  if p_preferred_crate is not null
    and p_preferred_crate not in ('cosmetic', 'mythic', 'wild', 'enchanted', 'fusion') then
    return jsonb_build_object('prepared', false, 'has_more', false, 'skipped', 'crate_not_preloaded');
  end if;

  if not pg_try_advisory_xact_lock(hashtextextended('economy:' || uid, 0)) then
    return jsonb_build_object('prepared', false, 'has_more', true, 'skipped', 'user_busy');
  end if;

  delete from public.bf_crate_pre_purchase_preloads
  where user_id = uid
    and generation_day < (clock_timestamp() at time zone 'America/New_York')::date;

  select inventory.crate_key
  into selected_crate
  from public.bf_crate_inventory inventory
  join public.bf_crate_types crate on crate.key = inventory.crate_key
  join public.bf_crate_preload_purchase_inventory purchased
    on purchased.user_id = inventory.user_id
   and purchased.crate_key = inventory.crate_key
  where inventory.user_id = uid
    and inventory.quantity > 0
    and purchased.quantity > 0
    and crate.enabled
    and inventory.crate_key = any(array['cosmetic', 'mythic', 'wild', 'enchanted', 'fusion'])
    and (
      select count(*) from public.bf_crate_opening_preloads preload
      where preload.user_id = uid and preload.crate_key = inventory.crate_key
    ) + (
      select count(*) from public.bf_crate_pre_purchase_preloads preload
      where preload.user_id = uid and preload.crate_key = inventory.crate_key
    ) < 11
    and coalesce((public.bf_crate_config(inventory.crate_key)->>'available')::boolean, false)
  order by case when inventory.crate_key = p_preferred_crate then 0 else 1 end,
           inventory.updated_at, inventory.crate_key
  limit 1
  for update of inventory, purchased;

  if selected_crate is null then
    return jsonb_build_object('prepared', false, 'has_more', false, 'skipped', 'no_purchased_crate_ready');
  end if;

  select count(*)::integer into queued
  from public.bf_crate_opening_preloads
  where user_id = uid and crate_key = selected_crate;

  select * into escrow
  from public.bf_crate_pre_purchase_preloads
  where user_id = uid
    and crate_key = selected_crate
    and generation_day = (clock_timestamp() at time zone 'America/New_York')::date
  order by prepared_at, id
  limit 1
  for update;

  previous_seed := coalesce(current_setting('bf.crate_preload_seed', true), '');
  previous_counter := coalesce(current_setting('bf.crate_preload_rng_counter', true), '');
  if found then
    perform set_config('bf.crate_preload_seed', escrow.seed::text, true);
    perform set_config('bf.crate_preload_rng_counter', '0', true);
  end if;

  internal_request := gen_random_uuid();
  result := public.bf_open_crate_inventory_item_before_preloads(
    internal_request,
    selected_crate,
    false
  );
  opening := result->'opening';
  if opening is null or opening = 'null'::jsonb then
    raise exception 'The purchased crate did not produce a saved opening';
  end if;

  perform set_config('bf.crate_preload_seed', previous_seed, true);
  perform set_config('bf.crate_preload_rng_counter', previous_counter, true);
  if escrow.id is not null then
    delete from public.bf_crate_pre_purchase_preloads where id = escrow.id;
  end if;

  insert into public.bf_crate_opening_preloads(
    user_id, crate_key, source_request_id, opening
  )
  values (uid, selected_crate, internal_request, opening);

  delete from public.bf_crate_inventory_opens
  where user_id = uid and request_id = internal_request;

  -- The background worker performs one item per call and will check for more
  -- on its next pass instead of rescanning every crate after reward generation.
  has_more := true;

  return jsonb_build_object(
    'prepared', true,
    'crate_key', selected_crate,
    'queued', queued + 1,
    'limit_per_crate', 11,
    'has_more', has_more
  );
end
$$;

create or replace function public.bf_preload_next_unpurchased_crate()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  is_guest boolean;
  last_active timestamptz;
  selected_crate text;
  current_day date := (clock_timestamp() at time zone 'America/New_York')::date;
  seed_value double precision;
  internal_request uuid;
  simulated jsonb;
  preview jsonb;
  seed_setting text;
  seed_counter_setting text;
  rollback_message text;
  queued integer;
  has_more boolean := true;
begin
  if uid is null then
    raise exception 'Sign in to prepare crates';
  end if;
  select coalesce(u.is_anonymous, false)
  into is_guest
  from auth.users u
  where u.id = uid;
  if not found or is_guest then
    return jsonb_build_object('prepared', false, 'has_more', false, 'skipped', 'guest');
  end if;

  select activity.last_active_at
  into last_active
  from public.bf_crate_preload_activity activity
  where activity.user_id = uid;
  if not found or last_active < clock_timestamp() - interval '24 hours' then
    return jsonb_build_object('prepared', false, 'has_more', false, 'skipped', 'inactive');
  end if;

  if not pg_try_advisory_xact_lock(hashtextextended('economy:' || uid, 0)) then
    return jsonb_build_object('prepared', false, 'has_more', true, 'skipped', 'user_busy');
  end if;

  delete from public.bf_crate_pre_purchase_preloads
  where user_id = uid and generation_day < current_day;

  if exists (
    select 1
    from public.bf_crate_inventory inventory
    join public.bf_crate_preload_purchase_inventory purchased
      on purchased.user_id = inventory.user_id and purchased.crate_key = inventory.crate_key
    join public.bf_crate_types crate on crate.key = inventory.crate_key
    where inventory.user_id = uid
      and inventory.quantity > 0 and purchased.quantity > 0 and crate.enabled
      and inventory.crate_key = any(array['cosmetic', 'mythic', 'wild', 'enchanted', 'fusion'])
      and coalesce((public.bf_crate_config(inventory.crate_key)->>'available')::boolean, false)
      and (
        select count(*) from public.bf_crate_opening_preloads preload
        where preload.user_id = uid and preload.crate_key = inventory.crate_key
      ) + (
        select count(*) from public.bf_crate_pre_purchase_preloads preload
        where preload.user_id = uid and preload.crate_key = inventory.crate_key
          and preload.generation_day = current_day
      ) < 11
  ) then
    return jsonb_build_object(
      'prepared', false,
      'has_more', true,
      'skipped', 'purchased_crates_pending'
    );
  end if;

  select crate.key
  into selected_crate
  from public.bf_crate_types crate
  where crate.enabled
    and crate.key = any(array['cosmetic', 'mythic', 'wild', 'enchanted', 'fusion'])
    and coalesce((public.bf_crate_config(crate.key)->>'available')::boolean, false)
    and (
      select count(*) from public.bf_crate_opening_preloads preload
      where preload.user_id = uid and preload.crate_key = crate.key
    ) + (
      select count(*) from public.bf_crate_pre_purchase_preloads preload
      where preload.user_id = uid and preload.crate_key = crate.key
        and preload.generation_day = current_day
    ) < 11
  order by array_position(array['wild', 'enchanted', 'fusion', 'mythic', 'cosmetic'], crate.key)
  limit 1;

  if selected_crate is null then
    return jsonb_build_object('prepared', false, 'has_more', false, 'skipped', 'no_unpurchased_crate_ready');
  end if;

  seed_value := (public.bf_random_int(2000000001) - 1000000000)::double precision / 1000000000;
  internal_request := gen_random_uuid();
  seed_setting := coalesce(current_setting('bf.crate_preload_seed', true), '');
  seed_counter_setting := coalesce(current_setting('bf.crate_preload_rng_counter', true), '');

  -- Simulate the actual inventory-open transaction inside a savepoint. Its
  -- complete result is escrowed, while inventory, cards, currencies and rewards
  -- all roll back before the escrow row is written.
  begin
    perform set_config('bf.crate_preload_seed', seed_value::text, true);
    perform set_config('bf.crate_preload_rng_counter', '0', true);
    insert into public.bf_crate_inventory(user_id, crate_key, quantity)
    values (uid, selected_crate, 1)
    on conflict (user_id, crate_key) do update
      set quantity = public.bf_crate_inventory.quantity + 1,
          updated_at = clock_timestamp();
    simulated := public.bf_open_crate_inventory_item_before_preloads(
      internal_request, selected_crate, false
    );
    preview := simulated->'opening';
    if preview is null or preview = 'null'::jsonb then
      raise exception 'Crate escrow simulation returned no opening';
    end if;
    raise exception using errcode = 'P0001', message = 'bf_crate_preload_simulation_rollback';
  exception when others then
    get stacked diagnostics rollback_message = message_text;
    if rollback_message <> 'bf_crate_preload_simulation_rollback' then
      raise;
    end if;
  end;
  perform set_config('bf.crate_preload_seed', seed_setting, true);
  perform set_config('bf.crate_preload_rng_counter', seed_counter_setting, true);

  if preview is null or preview = 'null'::jsonb then
    raise exception 'The unpurchased crate could not be prepared';
  end if;
  insert into public.bf_crate_pre_purchase_preloads(
    user_id, crate_key, generation_day, seed, preview
  )
  values (uid, selected_crate, current_day, seed_value, preview);

  select count(*)::integer into queued
  from public.bf_crate_pre_purchase_preloads
  where user_id = uid and crate_key = selected_crate and generation_day = current_day;

  return jsonb_build_object(
    'prepared', true,
    'crate_key', selected_crate,
    'queued', queued,
    'limit_per_crate', 11,
    'granted', false,
    'has_more', has_more
  );
end
$$;

revoke all on function public.bf_preload_next_unpurchased_crate() from public, anon, authenticated;
grant execute on function public.bf_preload_next_unpurchased_crate() to service_role;
revoke all on function public.bf_preload_next_purchased_crate(text) from public, anon;
grant execute on function public.bf_preload_next_purchased_crate(text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
