begin;
select set_config('search_path', 'public, pg_temp', true);

create or replace function public.bf_pet_pill_cost_for_levels(
  p_level bigint,
  p_quantity integer
)
returns numeric
language sql
immutable
set search_path = public, pg_temp
as $function$
  with bounds as (
    select
      greatest(coalesce(p_level, 0), 0)::numeric as current_level,
      greatest(coalesce(p_level, 0), 0)::numeric
        + greatest(coalesce(p_quantity, 0), 0)::numeric as target_level
  ),
  totals as (
    select
      current_level,
      target_level,
      50 * floor(current_level / 100) * (floor(current_level / 100) + 1)
        + mod(current_level, 100) * (floor(current_level / 100) + 1) as current_cost,
      50 * floor(target_level / 100) * (floor(target_level / 100) + 1)
        + mod(target_level, 100) * (floor(target_level / 100) + 1) as target_cost
    from bounds
  )
  select target_cost - current_cost from totals
$function$;

revoke all on function public.bf_pet_pill_cost_for_levels(bigint, integer)
  from public, anon, authenticated;

create or replace function public.bf_pet_pills_use(
  p_card uuid,
  p_quantity integer,
  p_request uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  cp public.bf_companions;
  receipt public.bf_pet_pill_receipts;
  r jsonb;
  n integer;
  pill_cost numeric;
  target_level numeric;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  if p_request is null then raise exception 'Request identity required'; end if;
  if p_quantity is null or p_quantity < 1 then raise exception 'Choose at least one level'; end if;

  perform 1 from public.profiles where id = uid for update;
  select * into receipt
  from public.bf_pet_pill_receipts
  where user_id = uid and request_id = p_request;
  if found then
    if receipt.card_id <> p_card
      or coalesce((receipt.result->>'quantity')::integer, 1) <> p_quantity
    then
      raise exception 'Pill retry must use the same pet and level quantity';
    end if;
    return receipt.result || '{"already_applied":true}';
  end if;

  perform public.bf_care_tick();
  select p.* into cp
  from public.bf_companions p
  join public.cards c on c.id = p.card_id and c.owner_id = uid and c.copies > 0
  where p.card_id = p_card and p.user_id = uid
  for update of p;
  if cp.card_id is null then raise exception 'Choose an owned Care Den pet'; end if;

  pill_cost := public.bf_pet_pill_cost_for_levels(cp.level, p_quantity);
  if pill_cost < 1 then raise exception 'Choose at least one level'; end if;
  if pill_cost > 2147483647::numeric then raise exception 'Not enough Pet Pills available'; end if;
  target_level := cp.level::numeric + p_quantity::numeric;
  if target_level > 9223372036854775807::numeric then
    raise exception 'This level-up exceeds the supported level range';
  end if;

  update public.bf_care_wallets
  set pet_pills = pet_pills - pill_cost::integer
  where user_id = uid and pet_pills::numeric >= pill_cost
  returning pet_pills into n;
  if not found then raise exception 'Not enough Pet Pills available'; end if;

  update public.bf_companions
  set level = target_level::bigint
  where card_id = p_card and user_id = uid;

  r := jsonb_build_object(
    'level', target_level::bigint,
    'xp', cp.xp,
    'pet_pills', n,
    'quantity', p_quantity,
    'pills_used', pill_cost
  );
  insert into public.bf_pet_pill_receipts(user_id, request_id, card_id, result)
  values(uid, p_request, p_card, r);
  return r;
end
$function$;

notify pgrst, 'reload schema';
commit;
