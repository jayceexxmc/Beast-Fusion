begin;
set local lock_timeout = '5s';

-- A large inventory opening is sent as one idempotent transaction per crate.
-- Only the final step needs the complete shop state; rebuilding it for every
-- step wastes most of the request time and can make the batch appear stuck.
create function public.bf_open_crate_inventory_item(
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
  old public.bf_crate_inventory_opens;
  stock integer;
  previous_inventory_setting text;
  previous_deferred_state text;
  child uuid;
  res jsonb;
  opening jsonb;
  openings jsonb;
begin
  if uid is null then raise exception 'Sign in to open crates'; end if;
  if p_request is null then raise exception 'A unique request ID is required'; end if;
  if p_crate in ('mythic_plus', 'unique') then
    raise exception 'Open special Ranked crates on the Ranked page';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('economy:' || uid, 0));

  select * into old
  from public.bf_crate_inventory_opens
  where user_id = uid and request_id = p_request;

  if found then
    if old.quantity <> 1 or old.crate_key <> p_crate then
      raise exception 'This open request has different details';
    end if;
    return jsonb_build_object(
      'state', case when p_include_state then public.bf_economy_state() else '{}'::jsonb end,
      'opening', old.openings->0,
      'openings', old.openings,
      'change', jsonb_build_object('kind', 'crate_open', 'amount', 0, 'already_applied', true)
    );
  end if;

  select quantity into stock
  from public.bf_crate_inventory
  where user_id = uid and crate_key = p_crate
  for update;
  if coalesce(stock, 0) < 1 then raise exception 'Not enough unopened crates of this type'; end if;

  update public.bf_crate_inventory
  set quantity = quantity - 1, updated_at = clock_timestamp()
  where user_id = uid and crate_key = p_crate;

  previous_inventory_setting := coalesce(current_setting('bf.inventory_crate_open', true), '');
  previous_deferred_state := coalesce(current_setting('bf.defer_crate_state', true), '');
  perform set_config('bf.defer_crate_state', uid::text, true);
  perform set_config('bf.inventory_crate_open', uid::text, true);

  child := md5('beast-fusion-open-inventory:' || uid || ':' || p_request || ':1')::uuid;
  res := public.bf_economy_action(
    'buy_crate',
    jsonb_build_object('request_id', child, 'crate', p_crate)
  );
  opening := res->'opening';
  if opening is null or opening = 'null'::jsonb then
    raise exception 'Crate opening did not produce a receipt';
  end if;

  perform set_config('bf.inventory_crate_open', previous_inventory_setting, true);
  perform set_config('bf.defer_crate_state', previous_deferred_state, true);

  openings := jsonb_build_array(opening);
  insert into public.bf_crate_inventory_opens(user_id, request_id, crate_key, quantity, openings)
  values (uid, p_request, p_crate, 1, openings);

  return jsonb_build_object(
    'state', case when p_include_state then public.bf_economy_state() else '{}'::jsonb end,
    'opening', opening,
    'openings', openings,
    'change', jsonb_build_object('kind', 'crate_open', 'amount', 0, 'already_applied', false)
  );
end
$$;

revoke all on function public.bf_open_crate_inventory_item(uuid, text, boolean) from public, anon;
grant execute on function public.bf_open_crate_inventory_item(uuid, text, boolean) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
