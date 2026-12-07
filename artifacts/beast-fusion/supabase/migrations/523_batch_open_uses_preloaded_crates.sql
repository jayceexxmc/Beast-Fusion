begin;

do $$
declare
  definition text;
begin
  if to_regprocedure('public.bf_open_crate_inventory(uuid,integer,text)') is null then
    raise exception 'Live crate batch opener is unavailable';
  end if;

  definition := pg_get_functiondef('public.bf_open_crate_inventory(uuid,integer,text)'::regprocedure);
  definition := replace(
    definition,
    'FUNCTION public.bf_open_crate_inventory(',
    'FUNCTION public.bf_open_crate_inventory_before_preloads('
  );
  execute definition;
end $$;

revoke all on function public.bf_open_crate_inventory_before_preloads(uuid,integer,text) from public, anon, authenticated;

create or replace function public.bf_open_crate_inventory(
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
  stock integer;
  queued_count integer;
  cfg jsonb;
  i integer;
  child uuid;
  item_result jsonb;
  opening jsonb;
  openings jsonb := '[]'::jsonb;
begin
  if uid is null then
    raise exception 'Sign in to open crates';
  end if;
  if p_request is null or p_quantity not between 1 and 11 then
    raise exception 'Choose 1 to 11 crates';
  end if;
  if p_crate in ('mythic_plus', 'unique') then
    raise exception 'Open special Ranked crates on the Ranked page';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('economy:' || uid, 0));
  select * into old
  from public.bf_crate_inventory_opens
  where user_id = uid and request_id = p_request;
  if found then
    return public.bf_open_crate_inventory_before_preloads(p_request, p_quantity, p_crate);
  end if;

  select count(*)::integer into queued_count
  from public.bf_crate_opening_preloads
  where user_id = uid and crate_key = p_crate;
  if coalesce(queued_count, 0) = 0 then
    return public.bf_open_crate_inventory_before_preloads(p_request, p_quantity, p_crate);
  end if;

  cfg := public.bf_crate_config(p_crate);
  if not coalesce((cfg->>'available')::boolean, false) then
    raise exception '%', cfg->>'unavailable_reason';
  end if;

  select quantity into stock
  from public.bf_crate_inventory
  where user_id = uid and crate_key = p_crate
  for update;
  if coalesce(stock, 0) + coalesce(queued_count, 0) < p_quantity then
    raise exception 'Not enough unopened crates of this type';
  end if;

  for i in 1..p_quantity loop
    child := md5('beast-fusion-open-inventory:' || uid || ':' || p_request || ':' || i)::uuid;
    item_result := public.bf_open_crate_inventory_item(child, p_crate, i = p_quantity);
    if item_result->'opening' is null or item_result->'opening' = 'null'::jsonb then
      raise exception 'Crate opening did not produce a receipt';
    end if;
    opening := item_result->'opening';
    openings := openings || jsonb_build_array(opening);
  end loop;

  insert into public.bf_crate_inventory_opens(user_id, request_id, crate_key, quantity, openings)
  values (uid, p_request, p_crate, p_quantity, openings);

  return jsonb_build_object(
    'state', item_result->'state',
    'quick_state', item_result->'quick_state',
    'opening', openings->(p_quantity - 1),
    'openings', openings,
    'change', jsonb_build_object(
      'kind', 'crate_open',
      'amount', 0,
      'already_applied', false
    )
  );
end
$$;

revoke all on function public.bf_open_crate_inventory(uuid,integer,text) from public, anon;
grant execute on function public.bf_open_crate_inventory(uuid,integer,text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
