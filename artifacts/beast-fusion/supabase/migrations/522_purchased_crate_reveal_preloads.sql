begin;

-- Preserve the current transaction-safe implementations for fallback opens and
-- economy reads. The preload path processes only crates already in inventory.
do $clone$
declare
  definition text;
begin
  if to_regprocedure('public.bf_open_crate_inventory_item_before_preloads(uuid,text,boolean)') is null then
    definition := pg_get_functiondef('public.bf_open_crate_inventory_item(uuid,text,boolean)'::regprocedure);
    definition := replace(
      definition,
      'FUNCTION public.bf_open_crate_inventory_item(',
      'FUNCTION public.bf_open_crate_inventory_item_before_preloads('
    );
    execute definition;
  end if;

  if to_regprocedure('public.bf_economy_state_before_preloads()') is null then
    definition := pg_get_functiondef('public.bf_economy_state()'::regprocedure);
    definition := replace(
      definition,
      'FUNCTION public.bf_economy_state()',
      'FUNCTION public.bf_economy_state_before_preloads()'
    );
    execute definition;
  end if;
end
$clone$;

create table public.bf_crate_opening_preloads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  crate_key text not null references public.bf_crate_types(key),
  source_request_id uuid not null,
  opening jsonb not null,
  prepared_at timestamptz not null default clock_timestamp(),
  unique (user_id, source_request_id)
);

create index bf_crate_opening_preloads_ready_idx
  on public.bf_crate_opening_preloads(user_id, crate_key, prepared_at, id);

alter table public.bf_crate_opening_preloads enable row level security;
revoke all on public.bf_crate_opening_preloads from public, anon, authenticated;
grant all on public.bf_crate_opening_preloads to service_role;

create table public.bf_crate_preload_activity (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  last_active_at timestamptz not null default clock_timestamp()
);

alter table public.bf_crate_preload_activity enable row level security;
revoke all on public.bf_crate_preload_activity from public, anon, authenticated;
grant all on public.bf_crate_preload_activity to service_role;

-- Track only paid inventory (including the 10+1 purchase bonus). Earned or
-- gifted crates continue through the ordinary open path.
create table public.bf_crate_preload_purchase_inventory (
  user_id uuid not null references public.profiles(id) on delete cascade,
  crate_key text not null references public.bf_crate_types(key),
  quantity integer not null default 0 check (quantity >= 0),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, crate_key)
);

alter table public.bf_crate_preload_purchase_inventory enable row level security;
revoke all on public.bf_crate_preload_purchase_inventory from public, anon, authenticated;
grant all on public.bf_crate_preload_purchase_inventory to service_role;

with purchases as (
  select user_id, crate_key, sum(quantity + coalesce(bonus_quantity, 0))::integer as quantity
  from public.bf_crate_inventory_purchases
  group by user_id, crate_key
), opened as (
  select user_id, crate_key, sum(quantity)::integer as quantity
  from public.bf_crate_inventory_opens
  group by user_id, crate_key
)
insert into public.bf_crate_preload_purchase_inventory(user_id, crate_key, quantity)
select purchases.user_id, purchases.crate_key,
  least(
    coalesce(inventory.quantity, 0),
    greatest(purchases.quantity - coalesce(opened.quantity, 0), 0)
  )
from purchases
left join opened using (user_id, crate_key)
left join public.bf_crate_inventory inventory using (user_id, crate_key)
where least(
  coalesce(inventory.quantity, 0),
  greatest(purchases.quantity - coalesce(opened.quantity, 0), 0)
) > 0
on conflict (user_id, crate_key) do update
set quantity = excluded.quantity,
    updated_at = clock_timestamp();

create or replace function public.bf_track_crate_purchase_for_preload()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  insert into public.bf_crate_preload_purchase_inventory(user_id, crate_key, quantity)
  values (new.user_id, new.crate_key, new.quantity + coalesce(new.bonus_quantity, 0))
  on conflict (user_id, crate_key) do update
    set quantity = public.bf_crate_preload_purchase_inventory.quantity + excluded.quantity,
        updated_at = clock_timestamp();
  return new;
end
$function$;

create trigger bf_track_crate_purchase_for_preload
after insert on public.bf_crate_inventory_purchases
for each row execute function public.bf_track_crate_purchase_for_preload();

create or replace function public.bf_track_crate_inventory_preload_consumption()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if new.quantity < old.quantity then
    update public.bf_crate_preload_purchase_inventory
    set quantity = greatest(quantity - (old.quantity - new.quantity), 0),
        updated_at = clock_timestamp()
    where user_id = old.user_id and crate_key = old.crate_key;
  end if;
  return new;
end
$function$;

create trigger bf_track_crate_inventory_preload_consumption
after update of quantity on public.bf_crate_inventory
for each row execute function public.bf_track_crate_inventory_preload_consumption();

create or replace function public.bf_economy_state()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  result jsonb;
  crate_counts jsonb;
  visible_inventory jsonb;
  visible_openings jsonb;
  opening_row record;
begin
  result := public.bf_economy_state_before_preloads();
  if uid is null
    or coalesce(current_setting('bf.defer_crate_state', true), '') = uid::text
    or jsonb_typeof(result) <> 'object' then
    return result;
  end if;

  visible_inventory := coalesce(result->'crate_inventory', '{}'::jsonb);
  for opening_row in
    select crate_key, count(*)::integer as queued
    from public.bf_crate_opening_preloads
    where user_id = uid
    group by crate_key
  loop
    visible_inventory := jsonb_set(
      visible_inventory,
      array[opening_row.crate_key],
      to_jsonb(coalesce((visible_inventory->>opening_row.crate_key)::integer, 0) + opening_row.queued),
      true
    );
  end loop;
  result := jsonb_set(result, '{crate_inventory}', visible_inventory, true);

  if jsonb_typeof(result->'openings') = 'array' then
    select coalesce(jsonb_agg(item.value order by item.ordinality), '[]'::jsonb)
    into visible_openings
    from jsonb_array_elements(result->'openings') with ordinality as item(value, ordinality)
    where not exists (
      select 1
      from public.bf_crate_opening_preloads preload
      where preload.user_id = uid
        and preload.opening->>'id' = item.value->>'id'
    );
    result := jsonb_set(result, '{openings}', visible_openings, true);
  end if;

  return result;
end
$function$;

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

  if p_preferred_crate in ('mythic_plus', 'unique') then
    raise exception 'Special Ranked crates cannot be preloaded here';
  end if;

  insert into public.bf_crate_preload_activity(user_id, last_active_at)
  values (uid, clock_timestamp())
  on conflict (user_id) do update
    set last_active_at = excluded.last_active_at;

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

  -- The internal opening request is not a client receipt. The reveal RPC will
  -- create the idempotent client receipt when the player chooses to open it.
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

create or replace function public.bf_open_crate_inventory_item(
  p_request uuid,
  p_crate text,
  p_include_state boolean
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  existing_receipt boolean;
  preload public.bf_crate_opening_preloads;
  result jsonb;
  quick_state jsonb;
  visible_stock integer;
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
      values (
        uid, p_request, p_crate, 1, jsonb_build_array(preload.opening)
      );
      delete from public.bf_crate_opening_preloads
      where id = preload.id and user_id = uid;
      new_reveal := true;
    end if;
  end if;

  result := public.bf_open_crate_inventory_item_before_preloads(
    p_request,
    p_crate,
    p_include_state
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
      select count(*)::integer
      from public.bf_crate_opening_preloads pending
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
$function$;

revoke all on function public.bf_open_crate_inventory_item_before_preloads(uuid,text,boolean) from public, anon, authenticated;
revoke all on function public.bf_economy_state_before_preloads() from public, anon, authenticated;
revoke all on function public.bf_preload_next_purchased_crate(text) from public, anon;
grant execute on function public.bf_preload_next_purchased_crate(text) to authenticated;

notify pgrst, 'reload schema';
commit;
