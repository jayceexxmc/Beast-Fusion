begin;

alter table public.bf_crate_preload_activity
  add column if not exists last_preload_attempt_at timestamptz;

create index if not exists bf_crate_preload_activity_worker_idx
  on public.bf_crate_preload_activity (
    last_preload_attempt_at asc nulls first,
    last_active_at desc,
    user_id
  );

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
  skipped integer := 0;
  has_more boolean := false;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('bf:crate-preload-background-worker', 0)) then
    return jsonb_build_object(
      'attempted', 0,
      'prepared', 0,
      'skipped', 'worker_busy',
      'has_more', true
    );
  end if;

  while attempted < max_items loop
    target_user := null;

    select activity.user_id
    into target_user
    from public.bf_crate_preload_activity activity
    join auth.users player on player.id = activity.user_id
    where activity.last_active_at >= clock_timestamp() - interval '24 hours'
      and not coalesce(player.is_anonymous, false)
      and exists (
        select 1
        from public.bf_crate_inventory inventory
        join public.bf_crate_types crate on crate.key = inventory.crate_key
        join public.bf_crate_preload_purchase_inventory purchased
          on purchased.user_id = inventory.user_id
         and purchased.crate_key = inventory.crate_key
        where inventory.user_id = activity.user_id
          and inventory.quantity > 0
          and purchased.quantity > 0
          and crate.enabled
          and inventory.crate_key not in ('mythic_plus', 'unique')
          and (
            select count(*)
            from public.bf_crate_opening_preloads preload
            where preload.user_id = activity.user_id
              and preload.crate_key = inventory.crate_key
          ) < 11
          and coalesce((public.bf_crate_config(inventory.crate_key)->>'available')::boolean, false)
      )
    order by activity.last_preload_attempt_at asc nulls first,
             activity.last_active_at desc,
             activity.user_id
    limit 1
    for update of activity skip locked;

    if target_user is null then
      exit;
    end if;

    update public.bf_crate_preload_activity
    set last_preload_attempt_at = clock_timestamp()
    where user_id = target_user;

    -- The existing user-scoped RPC and its opening transaction remain the
    -- authority for purchase checks, activity limits, inventory and rewards.
    perform set_config('request.jwt.claim.sub', target_user::text, true);
    preload_result := public.bf_preload_next_purchased_crate(null);
    attempted := attempted + 1;

    if coalesce((preload_result->>'prepared')::boolean, false) then
      prepared := prepared + 1;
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
        select 1
        from public.bf_crate_inventory inventory
        join public.bf_crate_types crate on crate.key = inventory.crate_key
        join public.bf_crate_preload_purchase_inventory purchased
          on purchased.user_id = inventory.user_id
         and purchased.crate_key = inventory.crate_key
        where inventory.user_id = activity.user_id
          and inventory.quantity > 0
          and purchased.quantity > 0
          and crate.enabled
          and inventory.crate_key not in ('mythic_plus', 'unique')
          and (
            select count(*)
            from public.bf_crate_opening_preloads preload
            where preload.user_id = activity.user_id
              and preload.crate_key = inventory.crate_key
          ) < 11
          and coalesce((public.bf_crate_config(inventory.crate_key)->>'available')::boolean, false)
      )
  ) into has_more;

  return jsonb_build_object(
    'attempted', attempted,
    'prepared', prepared,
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
