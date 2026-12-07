begin;

-- Return only the wallet and crate totals changed by a purchase. The client
-- refreshes the full economy snapshot after the purchase transaction commits.
create or replace function public.bf_purchase_crate_inventory(p_request uuid, p_quantity integer, p_crate text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  cfg jsonb;
  cost integer;
  w public.bf_wallets;
  old public.bf_crate_inventory_purchases;
  old_batch public.bf_crate_batches;
  stock integer;
  bonus integer;
  received integer;
  quick_state jsonb;
begin
  if uid is null then raise exception 'Sign in to buy crates'; end if;
  if p_request is null or p_quantity is null or p_quantity not between 1 and 10 then
    raise exception 'Choose 1 to 10 crates';
  end if;
  if p_crate is null or p_crate in ('mythic_plus', 'unique') then
    raise exception 'This crate is not sold in the earned-coin shop';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('economy:' || uid, 0));
  insert into public.bf_wallets(user_id) values (uid) on conflict do nothing;
  select * into w from public.bf_wallets where user_id = uid for update;

  select * into old
  from public.bf_crate_inventory_purchases
  where user_id = uid and request_id = p_request;
  if found then
    if old.quantity <> p_quantity or old.crate_key <> p_crate then
      raise exception 'This purchase receipt has different details';
    end if;
    select jsonb_build_object(
      'balance', coalesce((select balance from public.bf_wallets where user_id = uid), 0),
      'fusion_cells', coalesce((select fusion_cells from public.bf_care_wallets where user_id = uid), 0),
      'crate_key', p_crate,
      'crate_stock',
        coalesce((select quantity from public.bf_crate_inventory where user_id = uid and crate_key = p_crate), 0)
        + (select count(*)::integer from public.bf_crate_opening_preloads where user_id = uid and crate_key = p_crate),
      'server_time', clock_timestamp()
    ) into quick_state;
    return jsonb_build_object(
      'quick_state', quick_state,
      'purchase', jsonb_build_object(
        'crate_key', old.crate_key,
        'paid_quantity', old.quantity,
        'bonus_quantity', old.bonus_quantity,
        'received_quantity', old.quantity + old.bonus_quantity
      ),
      'change', jsonb_build_object('kind', 'crate_inventory', 'amount', -old.cost, 'already_applied', true)
    );
  end if;

  -- Never convert an old immediate-open receipt into another inventory purchase.
  select * into old_batch
  from public.bf_crate_batches
  where user_id = uid and request_id = p_request;
  if found then
    if old_batch.quantity <> p_quantity or old_batch.crate_key <> p_crate then
      raise exception 'This purchase receipt has different details';
    end if;
    select jsonb_build_object(
      'balance', coalesce((select balance from public.bf_wallets where user_id = uid), 0),
      'fusion_cells', coalesce((select fusion_cells from public.bf_care_wallets where user_id = uid), 0),
      'crate_key', p_crate,
      'crate_stock',
        coalesce((select quantity from public.bf_crate_inventory where user_id = uid and crate_key = p_crate), 0)
        + (select count(*)::integer from public.bf_crate_opening_preloads where user_id = uid and crate_key = p_crate),
      'server_time', clock_timestamp()
    ) into quick_state;
    return jsonb_build_object(
      'quick_state', quick_state,
      'change', jsonb_build_object('kind', 'crate', 'amount', -old_batch.cost, 'already_applied', true)
    );
  end if;

  cfg := public.bf_crate_config(p_crate);
  if coalesce((cfg->>'reward_only')::boolean, false) then
    raise exception 'This crate is not sold in the earned-coin shop';
  end if;
  if not coalesce((cfg->>'available')::boolean, false) then
    raise exception '%', cfg->>'unavailable_reason';
  end if;

  cost := (cfg->>'cost')::integer * p_quantity;
  bonus := case when p_quantity = 10 then 1 else 0 end;
  received := p_quantity + bonus;
  if w.balance < cost then raise exception 'Not enough coins to buy these crates'; end if;

  select quantity into stock
  from public.bf_crate_inventory
  where user_id = uid and crate_key = p_crate
  for update;
  if coalesce(stock, 0) + received > 1000000 then
    raise exception 'Crate inventory limit reached';
  end if;

  insert into public.bf_crate_inventory(user_id, crate_key, quantity)
  values (uid, p_crate, received)
  on conflict (user_id, crate_key) do update
    set quantity = bf_crate_inventory.quantity + excluded.quantity,
        updated_at = clock_timestamp()
  returning quantity into stock;
  if stock > 1000000 then raise exception 'Crate inventory limit reached'; end if;

  insert into public.bf_coin_events(user_id, event_key, kind, amount, details)
  values (
    uid,
    'crate-inventory:' || p_request,
    'crate',
    -cost,
    jsonb_build_object(
      'crate_key', p_crate,
      'quantity', p_quantity,
      'bonus_quantity', bonus,
      'received_quantity', received,
      'stored_unopened', true
    )
  );
  update public.bf_wallets
  set balance = balance - cost, updated_at = clock_timestamp()
  where user_id = uid;
  insert into public.bf_crate_inventory_purchases(user_id, request_id, crate_key, quantity, cost, bonus_quantity)
  values (uid, p_request, p_crate, p_quantity, cost, bonus);

  select jsonb_build_object(
    'balance', coalesce((select balance from public.bf_wallets where user_id = uid), 0),
    'fusion_cells', coalesce((select fusion_cells from public.bf_care_wallets where user_id = uid), 0),
    'crate_key', p_crate,
    'crate_stock',
      coalesce((select quantity from public.bf_crate_inventory where user_id = uid and crate_key = p_crate), 0)
      + (select count(*)::integer from public.bf_crate_opening_preloads where user_id = uid and crate_key = p_crate),
    'server_time', clock_timestamp()
  ) into quick_state;

  return jsonb_build_object(
    'quick_state', quick_state,
    'purchase', jsonb_build_object(
      'crate_key', p_crate,
      'paid_quantity', p_quantity,
      'bonus_quantity', bonus,
      'received_quantity', received
    ),
    'change', jsonb_build_object('kind', 'crate_inventory', 'amount', -cost, 'already_applied', false)
  );
end
$function$;

-- Keep the legacy batch RPC from doing the full economy/catalog snapshot while
-- it holds the per-account lock. Current clients open through per-crate RPCs.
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
  old public.bf_crate_inventory_opens;
  prepared_count integer;
  i integer;
  child uuid;
  step_result jsonb;
  openings jsonb := '[]'::jsonb;
  quick_state jsonb;
begin
  if uid is null then raise exception 'Sign in to open crates'; end if;
  if p_request is null or p_quantity is null or p_quantity not between 2 and 11 then
    raise exception 'Choose 2 to 11 prepared crates';
  end if;
  if p_crate is null or p_crate in ('mythic_plus', 'unique') then
    raise exception 'Open special Ranked crates on the Ranked page';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('economy:' || uid, 0));

  select * into old
  from public.bf_crate_inventory_opens
  where user_id = uid and request_id = p_request;
  if found then
    if old.quantity <> p_quantity or old.crate_key <> p_crate then
      raise exception 'This open request has different details';
    end if;
    select jsonb_build_object(
      'balance', coalesce((select balance from public.bf_wallets where user_id = uid), 0),
      'fusion_cells', coalesce((select fusion_cells from public.bf_care_wallets where user_id = uid), 0),
      'crate_key', p_crate,
      'crate_stock',
        coalesce((select quantity from public.bf_crate_inventory where user_id = uid and crate_key = p_crate), 0)
        + (select count(*)::integer from public.bf_crate_opening_preloads where user_id = uid and crate_key = p_crate),
      'server_time', clock_timestamp()
    ) into quick_state;
    return jsonb_build_object(
      'quick_state', quick_state,
      'opening', old.openings->(p_quantity - 1),
      'openings', old.openings,
      'change', jsonb_build_object('kind', 'crate_open', 'amount', 0, 'already_applied', true)
    );
  end if;

  select count(*)::integer into prepared_count
  from public.bf_crate_opening_preloads
  where user_id = uid and crate_key = p_crate;
  if coalesce(prepared_count, 0) < p_quantity then
    raise exception 'Not enough prepared crate rewards' using errcode = 'P0001';
  end if;

  for i in 1..p_quantity loop
    child := md5('beast-fusion-open-inventory:' || uid || ':' || p_request || ':' || i)::uuid;
    step_result := public.bf_open_crate_inventory_item(child, p_crate, false);
    if step_result->'opening' is null or step_result->'opening' = 'null'::jsonb then
      raise exception 'Crate opening did not produce a receipt';
    end if;
    openings := openings || jsonb_build_array(step_result->'opening');
  end loop;

  insert into public.bf_crate_inventory_opens(user_id, request_id, crate_key, quantity, openings)
  values (uid, p_request, p_crate, p_quantity, openings);

  select jsonb_build_object(
    'balance', coalesce((select balance from public.bf_wallets where user_id = uid), 0),
    'fusion_cells', coalesce((select fusion_cells from public.bf_care_wallets where user_id = uid), 0),
    'crate_key', p_crate,
    'crate_stock',
      coalesce((select quantity from public.bf_crate_inventory where user_id = uid and crate_key = p_crate), 0)
      + (select count(*)::integer from public.bf_crate_opening_preloads where user_id = uid and crate_key = p_crate),
    'server_time', clock_timestamp()
  ) into quick_state;

  return jsonb_build_object(
    'quick_state', quick_state,
    'opening', openings->(p_quantity - 1),
    'openings', openings,
    'change', jsonb_build_object('kind', 'crate_open', 'amount', 0, 'already_applied', false)
  );
end
$$;

revoke all on function public.bf_open_preloaded_crate_batch(uuid, integer, text) from public, anon;
grant execute on function public.bf_open_preloaded_crate_batch(uuid, integer, text) to authenticated, service_role;

-- Prepare rewards for accounts that were active recently, but do not make
-- background generation compete with someone currently using the game.
create or replace function public.bf_preload_recent_purchased_crates(p_max_items integer default 10)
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
      and activity.last_active_at <= clock_timestamp() - interval '1 minute'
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

    if target_user is null then exit; end if;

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
      and activity.last_active_at <= clock_timestamp() - interval '1 minute'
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

notify pgrst, 'reload schema';
commit;
