begin;

-- The game's normal random draws use cryptographic bytes, not setseed(). For
-- escrow replay only, derive a private deterministic stream from the saved seed
-- and a transaction-local counter. Ordinary gameplay keeps cryptographic rolls.
create or replace function public.bf_random_int(p_limit integer)
returns integer
language plpgsql
volatile
set search_path = public, pg_temp
as $$
declare
  b bytea;
  n bigint;
  escrow_seed text := nullif(current_setting('bf.crate_preload_seed', true), '');
  counter_value bigint;
begin
  if p_limit <= 0 then
    raise exception 'Random limit must be positive';
  end if;
  if escrow_seed is null then
    b := public.bf_random_bytes(4);
  else
    counter_value := coalesce(
      nullif(current_setting('bf.crate_preload_rng_counter', true), ''),
      '0'
    )::bigint;
    perform set_config('bf.crate_preload_rng_counter', (counter_value + 1)::text, true);
    b := decode(substr(md5(escrow_seed || ':' || counter_value::text), 1, 8), 'hex');
  end if;
  n := get_byte(b,0)::bigint*16777216
    + get_byte(b,1)::bigint*65536
    + get_byte(b,2)::bigint*256
    + get_byte(b,3);
  return mod(n, p_limit)::integer;
end
$$;

-- These are account-specific, unpurchased crate previews. They contain a
-- deterministic roll and its preview, but no reward is committed until a
-- matching crate is purchased and opened.
create table public.bf_crate_pre_purchase_preloads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  crate_key text not null references public.bf_crate_types(key),
  generation_day date not null,
  seed double precision not null check (seed between -1 and 1),
  preview jsonb not null,
  prepared_at timestamptz not null default clock_timestamp()
);

create index bf_crate_pre_purchase_preloads_ready_idx
  on public.bf_crate_pre_purchase_preloads(user_id, crate_key, generation_day, prepared_at, id);

alter table public.bf_crate_pre_purchase_preloads enable row level security;
revoke all on public.bf_crate_pre_purchase_preloads from public, anon, authenticated;
grant all on public.bf_crate_pre_purchase_preloads to service_role;

-- Make randomized tie-breaks reproducible for escrowed rolls. Ordinary opens
-- retain their existing random ordering when the private seed setting is absent.
do $patch_seeded_crate_randomness$
declare
  definition text;
  old text;
  replacement text;
begin
  definition := pg_get_functiondef('public.bf_grant_crate_cards(uuid,text)'::regprocedure);
  old := 'order by(c.duplicate=is_duplicate)desc,gen_random_uuid() limit 1;';
  replacement := $new$order by(c.duplicate=is_duplicate)desc,
    case when nullif(current_setting('bf.crate_preload_seed',true),'') is null
      then gen_random_uuid()::text
      else md5(current_setting('bf.crate_preload_seed',true)||coalesce(c.card_id,c.catalog_id)::text)
    end limit 1;$new$;
  if position(old in definition) = 0 then
    raise exception 'Unexpected crate-card random ordering';
  end if;
  execute replace(definition, old, replacement);

  definition := pg_get_functiondef('public.bf_crate_bonus_copy()'::regprocedure);
  old := 'order by gen_random_uuid() limit 1 for update;';
  replacement := $new$order by case
      when nullif(current_setting('bf.crate_preload_seed',true),'') is null then gen_random_uuid()::text
      else md5(current_setting('bf.crate_preload_seed',true)||c.id::text)
    end limit 1 for update;$new$;
  if position(old in definition) = 0 then
    raise exception 'Unexpected crate bonus-copy random ordering';
  end if;
  execute replace(definition, old, replacement);

  definition := pg_get_functiondef('public.bf_crate_variant_drop()'::regprocedure);
  old := 'order by gen_random_uuid() limit 1 for update;';
  replacement := $new$order by case
      when nullif(current_setting('bf.crate_preload_seed',true),'') is null then gen_random_uuid()::text
      else md5(current_setting('bf.crate_preload_seed',true)||cv.id::text)
    end limit 1 for update;$new$;
  if position(old in definition) = 0 then
    raise exception 'Unexpected crate variant random ordering';
  end if;
  execute replace(definition, old, replacement);

  definition := pg_get_functiondef('public.bf_crate_bonus_item_drops()'::regprocedure);
  old := $old$order by gen_random_uuid()
    limit 1;$old$;
  replacement := $new$order by case
      when nullif(current_setting('bf.crate_preload_seed',true),'') is null then gen_random_uuid()::text
      else md5(current_setting('bf.crate_preload_seed',true)||public.bf_cosmetic_catalog.kind||':'||public.bf_cosmetic_catalog.key)
    end
    limit 1;$new$;
  if position(old in definition) = 0 then
    raise exception 'Unexpected cosmetic crate random ordering';
  end if;
  execute replace(definition, old, replacement);
end
$patch_seeded_crate_randomness$;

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
  has_more boolean;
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

  perform pg_advisory_xact_lock(hashtextextended('economy:' || uid, 0));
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

  select exists (
    select 1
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
  ) into has_more;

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
  has_more boolean;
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

  perform pg_advisory_xact_lock(hashtextextended('economy:' || uid, 0));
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

  select exists (
    select 1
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
  ) into has_more;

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

create or replace function public.bf_open_crate_inventory_item(
  p_request uuid,
  p_crate text,
  p_include_state boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  existing_receipt boolean;
  preload public.bf_crate_opening_preloads;
  future_roll public.bf_crate_pre_purchase_preloads;
  result jsonb;
  quick_state jsonb;
  visible_stock integer;
  previous_seed text;
  previous_counter text;
  new_reveal boolean := false;
begin
  if uid is null then
    raise exception 'Sign in to open crates';
  end if;
  if p_request is null then
    raise exception 'A unique request ID is required';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('economy:' || uid, 0));
  select exists (
    select 1 from public.bf_crate_inventory_opens
    where user_id = uid and request_id = p_request
  ) into existing_receipt;

  if not existing_receipt then
    select * into preload
    from public.bf_crate_opening_preloads
    where user_id = uid and crate_key = p_crate
    order by prepared_at, id
    limit 1
    for update;

    if found then
      insert into public.bf_crate_inventory_opens(
        user_id, request_id, crate_key, quantity, openings
      )
      values (uid, p_request, p_crate, 1, jsonb_build_array(preload.opening));
      delete from public.bf_crate_opening_preloads
      where id = preload.id and user_id = uid;
      new_reveal := true;
    else
      -- An escrowed roll is usable only once matching paid stock exists and
      -- only on the Eastern day on which it was prepared.
      select escrow.* into future_roll
      from public.bf_crate_pre_purchase_preloads escrow
      join public.bf_crate_inventory inventory
        on inventory.user_id = escrow.user_id and inventory.crate_key = escrow.crate_key
      join public.bf_crate_preload_purchase_inventory purchased
        on purchased.user_id = escrow.user_id and purchased.crate_key = escrow.crate_key
      where escrow.user_id = uid
        and escrow.crate_key = p_crate
        and escrow.generation_day = (clock_timestamp() at time zone 'America/New_York')::date
        and inventory.quantity > 0
        and purchased.quantity > 0
      order by escrow.prepared_at, escrow.id
      limit 1
      for update of escrow;

      if future_roll.id is not null then
        previous_seed := coalesce(current_setting('bf.crate_preload_seed', true), '');
        previous_counter := coalesce(current_setting('bf.crate_preload_rng_counter', true), '');
        perform set_config('bf.crate_preload_seed', future_roll.seed::text, true);
        perform set_config('bf.crate_preload_rng_counter', '0', true);
        result := public.bf_open_crate_inventory_item_before_preloads(
          p_request, p_crate, p_include_state
        );
        perform set_config('bf.crate_preload_seed', previous_seed, true);
        perform set_config('bf.crate_preload_rng_counter', previous_counter, true);
        delete from public.bf_crate_pre_purchase_preloads where id = future_roll.id;
        return result;
      end if;
    end if;
  end if;

  result := public.bf_open_crate_inventory_item_before_preloads(
    p_request, p_crate, p_include_state
  );
  if new_reveal then
    result := jsonb_set(result, '{change,already_applied}', 'false'::jsonb, true);
  end if;

  select
    coalesce((
      select inventory.quantity
      from public.bf_crate_inventory inventory
      where inventory.user_id = uid and inventory.crate_key = p_crate
    ), 0)
    + (
      select count(*)::integer from public.bf_crate_opening_preloads pending
      where pending.user_id = uid and pending.crate_key = p_crate
    )
  into visible_stock;
  quick_state := result->'quick_state';
  if jsonb_typeof(quick_state) = 'object' then
    quick_state := jsonb_set(quick_state, '{crate_stock}', to_jsonb(visible_stock), true);
    result := jsonb_set(result, '{quick_state}', quick_state, true);
  end if;
  return result;
end
$$;

create or replace function public.bf_preload_recent_purchased_crates(
  p_max_items integer default 10
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  max_items integer := greatest(1, least(coalesce(p_max_items, 10), 20));
  target_user uuid;
  original_subject text := current_setting('request.jwt.claim.sub', true);
  preload_result jsonb;
  attempted integer := 0;
  prepared integer := 0;
  escrowed integer := 0;
  skipped integer := 0;
  has_more boolean := false;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('bf:crate-preload-background-worker', 0)) then
    return jsonb_build_object('attempted', 0, 'prepared', 0, 'skipped', 'worker_busy', 'has_more', true);
  end if;

  while attempted < max_items loop
    target_user := null;
    select activity.user_id into target_user
    from public.bf_crate_preload_activity activity
    join auth.users player on player.id = activity.user_id
    where activity.last_active_at >= clock_timestamp() - interval '24 hours'
      and not coalesce(player.is_anonymous, false)
      and (
        exists (
          select 1
          from public.bf_crate_inventory inventory
          join public.bf_crate_types crate on crate.key = inventory.crate_key
          join public.bf_crate_preload_purchase_inventory purchased
            on purchased.user_id = inventory.user_id and purchased.crate_key = inventory.crate_key
          where inventory.user_id = activity.user_id
            and inventory.quantity > 0 and purchased.quantity > 0 and crate.enabled
            and inventory.crate_key = any(array['cosmetic', 'mythic', 'wild', 'enchanted', 'fusion'])
            and coalesce((public.bf_crate_config(inventory.crate_key)->>'available')::boolean, false)
            and (
              select count(*) from public.bf_crate_opening_preloads preload
              where preload.user_id = activity.user_id and preload.crate_key = inventory.crate_key
            ) + (
              select count(*) from public.bf_crate_pre_purchase_preloads preload
              where preload.user_id = activity.user_id and preload.crate_key = inventory.crate_key
                and preload.generation_day = (clock_timestamp() at time zone 'America/New_York')::date
            ) < 11
        )
        or exists (
          select 1 from public.bf_crate_types crate
          where crate.enabled
            and crate.key = any(array['cosmetic', 'mythic', 'wild', 'enchanted', 'fusion'])
            and coalesce((public.bf_crate_config(crate.key)->>'available')::boolean, false)
            and (
              select count(*) from public.bf_crate_opening_preloads preload
              where preload.user_id = activity.user_id and preload.crate_key = crate.key
            ) + (
              select count(*) from public.bf_crate_pre_purchase_preloads preload
              where preload.user_id = activity.user_id and preload.crate_key = crate.key
                and preload.generation_day = (clock_timestamp() at time zone 'America/New_York')::date
            ) < 11
        )
      )
    order by activity.last_preload_attempt_at asc nulls first,
             activity.last_active_at desc, activity.user_id
    limit 1;

    if target_user is null then
      exit;
    end if;

    update public.bf_crate_preload_activity
    set last_preload_attempt_at = clock_timestamp()
    where user_id = target_user;
    perform set_config('request.jwt.claim.sub', target_user::text, true);

    preload_result := public.bf_preload_next_purchased_crate(null);
    if not coalesce((preload_result->>'prepared')::boolean, false) then
      preload_result := public.bf_preload_next_unpurchased_crate();
    end if;
    attempted := attempted + 1;
    if coalesce((preload_result->>'prepared')::boolean, false) then
      if coalesce((preload_result->>'granted')::boolean, true) then
        prepared := prepared + 1;
      else
        escrowed := escrowed + 1;
      end if;
    else
      skipped := skipped + 1;
    end if;
  end loop;

  perform set_config('request.jwt.claim.sub', coalesce(original_subject, ''), true);

  select exists (
    select 1
    from public.bf_crate_preload_activity activity
    join auth.users player on player.id = activity.user_id
    where activity.last_active_at >= clock_timestamp() - interval '24 hours'
      and not coalesce(player.is_anonymous, false)
      and exists (
        select 1 from public.bf_crate_types crate
        where crate.enabled
          and crate.key = any(array['cosmetic', 'mythic', 'wild', 'enchanted', 'fusion'])
          and coalesce((public.bf_crate_config(crate.key)->>'available')::boolean, false)
          and (
            select count(*) from public.bf_crate_opening_preloads preload
            where preload.user_id = activity.user_id and preload.crate_key = crate.key
          ) + (
            select count(*) from public.bf_crate_pre_purchase_preloads preload
            where preload.user_id = activity.user_id and preload.crate_key = crate.key
              and preload.generation_day = (clock_timestamp() at time zone 'America/New_York')::date
          ) < 11
      )
  ) into has_more;

  return jsonb_build_object(
    'attempted', attempted,
    'prepared', prepared,
    'escrowed', escrowed,
    'skipped', skipped,
    'has_more', has_more,
    'max_items', max_items
  );
end
$$;

revoke all on function public.bf_preload_recent_purchased_crates(integer) from public, anon, authenticated;
grant execute on function public.bf_preload_recent_purchased_crates(integer) to service_role;
revoke all on function public.bf_preload_next_purchased_crate(text) from public, anon;
grant execute on function public.bf_preload_next_purchased_crate(text) to authenticated, service_role;
revoke all on function public.bf_open_crate_inventory_item(uuid, text, boolean) from public, anon;
grant execute on function public.bf_open_crate_inventory_item(uuid, text, boolean) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
