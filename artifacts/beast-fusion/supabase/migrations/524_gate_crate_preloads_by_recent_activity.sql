begin;

create or replace function public.bf_record_crate_preload_activity()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  is_guest boolean;
  recorded_at timestamptz := clock_timestamp();
begin
  if uid is null then
    raise exception 'Sign in to record crate-preload activity';
  end if;

  select coalesce(u.is_anonymous, false)
  into is_guest
  from auth.users u
  where u.id = uid;

  if not found or is_guest then
    return jsonb_build_object('recorded', false, 'skipped', 'guest');
  end if;

  insert into public.bf_crate_preload_activity(user_id, last_active_at)
  values (uid, recorded_at)
  on conflict (user_id) do update
    set last_active_at = excluded.last_active_at;

  return jsonb_build_object('recorded', true, 'active_at', recorded_at);
end
$$;

revoke all on function public.bf_record_crate_preload_activity() from public, anon;
grant execute on function public.bf_record_crate_preload_activity() to authenticated, service_role;

create or replace function public.bf_preload_next_purchased_crate(
  p_preferred_crate text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  is_guest boolean;
  last_active timestamptz;
  selected_crate text;
  stock integer;
  queued integer;
  internal_request uuid;
  result jsonb;
  opening jsonb;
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
    return jsonb_build_object(
      'prepared', false,
      'has_more', false,
      'skipped', 'guest'
    );
  end if;

  select activity.last_active_at
  into last_active
  from public.bf_crate_preload_activity activity
  where activity.user_id = uid;

  if not found or last_active < clock_timestamp() - interval '24 hours' then
    return jsonb_build_object(
      'prepared', false,
      'has_more', false,
      'skipped', 'inactive'
    );
  end if;

  if p_preferred_crate in ('mythic_plus', 'unique') then
    raise exception 'Special Ranked crates cannot be preloaded here';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('economy:' || uid, 0));

  select inventory.crate_key, inventory.quantity
  into selected_crate, stock
  from public.bf_crate_inventory inventory
  join public.bf_crate_types crate on crate.key = inventory.crate_key
  join public.bf_crate_preload_purchase_inventory purchased
    on purchased.user_id = inventory.user_id
   and purchased.crate_key = inventory.crate_key
  where inventory.user_id = uid
    and inventory.quantity > 0
    and purchased.quantity > 0
    and crate.enabled
    and inventory.crate_key not in ('mythic_plus', 'unique')
    and (
      select count(*)
      from public.bf_crate_opening_preloads preload
      where preload.user_id = uid
        and preload.crate_key = inventory.crate_key
    ) < 11
    and coalesce((public.bf_crate_config(inventory.crate_key)->>'available')::boolean, false)
  order by
    case when inventory.crate_key = p_preferred_crate then 0 else 1 end,
    inventory.updated_at,
    inventory.crate_key
  limit 1
  for update of inventory, purchased;

  if selected_crate is null then
    return jsonb_build_object(
      'prepared', false,
      'has_more', false,
      'skipped', 'no_purchased_crate_ready'
    );
  end if;

  select count(*)::integer into queued
  from public.bf_crate_opening_preloads
  where user_id = uid and crate_key = selected_crate;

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
      and inventory.crate_key not in ('mythic_plus', 'unique')
      and (
        select count(*)
        from public.bf_crate_opening_preloads preload
        where preload.user_id = uid
          and preload.crate_key = inventory.crate_key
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
$function$;

revoke all on function public.bf_preload_next_purchased_crate(text) from public, anon;
grant execute on function public.bf_preload_next_purchased_crate(text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
