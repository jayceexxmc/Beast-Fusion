begin;
set local lock_timeout = '5s';

alter function public.bf_open_crate_inventory(uuid, integer, text)
  rename to bf_open_crate_inventory_before_graded_card;
revoke all on function public.bf_open_crate_inventory_before_graded_card(uuid, integer, text)
  from public, anon, authenticated;

create or replace function public.bf_open_crate_inventory(
  p_request uuid, p_quantity integer, p_crate text
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  prior_open public.bf_crate_inventory_opens;
  child uuid;
  item_result jsonb;
  opening jsonb;
  openings jsonb := '[]'::jsonb;
  i integer;
begin
  if p_crate <> 'graded_card' then
    return public.bf_open_crate_inventory_before_graded_card(
      p_request, p_quantity, p_crate
    );
  end if;
  if uid is null then raise exception 'Sign in to open packs'; end if;
  if p_request is null or p_quantity is null or p_quantity not between 1 and 11 then
    raise exception 'Choose 1 to 11 packs';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('economy:' || uid, 0));
  select * into prior_open
  from public.bf_crate_inventory_opens
  where user_id = uid and request_id = p_request;
  if found then
    return public.bf_open_crate_inventory_before_graded_card(
      p_request, p_quantity, p_crate
    );
  end if;

  for i in 1..p_quantity loop
    child := md5('beast-fusion-open-inventory:' || uid || ':' || p_request || ':' || i)::uuid;
    item_result := public.bf_open_crate_inventory_item(
      child, p_crate, i = p_quantity
    );
    if item_result->'opening' is null or item_result->'opening' = 'null'::jsonb then
      raise exception 'The graded pack did not return a saved card. Your batch is safe to resume.';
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
    'change', jsonb_build_object('kind', 'crate_open', 'amount', 0, 'already_applied', false)
  );
end
$$;
revoke all on function public.bf_open_crate_inventory(uuid, integer, text) from public, anon;
grant execute on function public.bf_open_crate_inventory(uuid, integer, text)
  to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
