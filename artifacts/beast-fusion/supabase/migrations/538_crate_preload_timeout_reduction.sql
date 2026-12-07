begin;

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
          select 1
          from public.bf_crate_types crate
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

    -- Do not wait on a player's economy transaction. The next worker pass can
    -- retry this account after other eligible players have been considered.
    if not pg_try_advisory_xact_lock(hashtextextended('economy:' || target_user, 0)) then
      preload_result := jsonb_build_object(
        'prepared', false,
        'has_more', true,
        'skipped', 'user_busy'
      );
    else
      preload_result := public.bf_preload_next_purchased_crate(null);
      if not coalesce((preload_result->>'prepared')::boolean, false) then
        preload_result := public.bf_preload_next_unpurchased_crate();
      end if;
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

  -- A successful or skipped attempt is enough reason for one more bounded
  -- worker pass. That pass will find no target and return has_more=false when
  -- the eligible queue is drained. Avoid rescanning every player's crate
  -- eligibility at the end of each reward-generation transaction.
  has_more := attempted > 0;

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
