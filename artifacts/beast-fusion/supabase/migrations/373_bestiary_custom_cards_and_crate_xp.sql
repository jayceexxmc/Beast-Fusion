create or replace function public.bf_bestiary(
  p_page_size integer,
  p_kind text default 'animal',
  p_search text default '',
  p_element text default null,
  p_rarity text default null,
  p_page integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  entries jsonb;
  total bigint;
  pattern text;
begin
  if auth.uid() is null then raise exception 'Sign in to view the Bestiary'; end if;
  if p_kind not in ('animal', 'fusion', 'custom')
    or p_page_size is null or p_page_size not in (20, 30, 40)
    or p_page < 0 or p_page > 100000
    or length(p_search) > 100 then
    raise exception 'Invalid Bestiary filter';
  end if;

  pattern := '%' || replace(replace(coalesce(p_search, ''), '%', ''), '_', '') || '%';
  with items as (
    select a.id::text id, 'animal:' || a.id::text identity, coalesce(s.name, a.name) name,
      a.element, null::text secondary_element, null::text tertiary_element,
      a.power, a.rarity, a.species, a.art_seed, 'Animal'::text category,
      exists(select 1 from public.bf_custom_public_card_details cd where cd.catalog_id = a.id) as is_custom,
      null::jsonb recipe, null::text fusion_founder_username, null::timestamptz fusion_discovered_at,
      m.founder_username mythical_founder_username, m.discovered_at mythical_discovered_at,
      s.image_path shared_image_path
    from public.bf_animal_catalog a
    left join public.bf_discoveries m on m.kind = 'mythical' and m.animal_id = a.id
    left join public.bf_shared_defaults s on s.identity = 'animal:' || a.id::text
    where p_kind in ('animal', 'custom')
    union all
    select f.identity, f.identity, coalesce(s.name, f.name), f.element, f.secondary_element, f.tertiary_element,
      f.power, f.rarity, f.species, f.art_seed, 'Fusion', false, f.recipe,
      f.founder_username, f.discovered_at, m.founder_username, m.discovered_at, s.image_path
    from public.bf_discoveries f
    left join public.bf_discoveries m on m.kind = 'mythical' and m.identity = f.identity
    left join public.bf_shared_defaults s on s.identity = f.identity
    where p_kind = 'fusion' and f.kind = 'fusion'
  ), filtered as (
    select * from items
    where not public.bf_catalog_retired(identity)
      and (p_kind <> 'custom' or is_custom)
      and (
        not (select art_only from public.bf_catalog_presentation where singleton)
        or nullif(trim(shared_image_path), '') is not null
      )
      and name ilike pattern
      and (p_element is null or element = p_element or secondary_element = p_element or tertiary_element = p_element)
      and (p_rarity is null or rarity = p_rarity)
  ), page as (
    select * from filtered order by name, id limit p_page_size offset p_page * p_page_size
  )
  select (select count(*) from filtered), coalesce((select jsonb_agg(to_jsonb(page)) from page), '[]')
    into total, entries;
  return jsonb_build_object(
    'entries', entries, 'total', total, 'kind', p_kind,
    'art_only', (select art_only from public.bf_catalog_presentation where singleton)
  );
end
$function$;

create or replace function public.bf_custom_card_owned_ids()
returns uuid[]
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  result_ids uuid[];
begin
  if uid is null then raise exception 'Sign in to view your cards'; end if;
  select coalesce(array_agg(distinct c.id), '{}'::uuid[])
    into result_ids
  from public.cards c
  where c.owner_id = uid
    and (
      exists (
        select 1 from public.bf_custom_public_card_details d
        where d.catalog_id = c.source_catalog_id
      )
      or exists (
        select 1 from public.bf_ranked_custom_requests r
        where r.card_id = c.id and r.user_id = uid and r.status = 'approved'
      )
    );
  return result_ids;
end
$function$;
revoke all on function public.bf_custom_card_owned_ids() from public, anon;
grant execute on function public.bf_custom_card_owned_ids() to authenticated;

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
  old public.bf_crate_inventory_opens;
  stock integer;
  previous_inventory_setting text;
  previous_deferred_state text;
  child uuid;
  res jsonb;
  opening jsonb;
  openings jsonb;
  quick_state jsonb;
  xp_before bigint;
  xp_after bigint;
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
    select jsonb_build_object(
      'balance', coalesce((select balance from public.bf_wallets where user_id = uid), 0),
      'fusion_cells', coalesce((select fusion_cells from public.bf_care_wallets where user_id = uid), 0),
      'crate_key', p_crate,
      'crate_stock', coalesce((select quantity from public.bf_crate_inventory where user_id = uid and crate_key = p_crate), 0),
      'server_time', clock_timestamp()
    ) into quick_state;
    return jsonb_build_object(
      'state', case when p_include_state then public.bf_economy_state() else '{}'::jsonb end,
      'quick_state', quick_state,
      'opening', old.openings->0,
      'openings', old.openings,
      'change', jsonb_build_object('kind', 'crate_open', 'amount', 0, 'already_applied', true)
    );
  end if;

  select total_xp into xp_before from public.profiles where id = uid for update;
  xp_before := coalesce(xp_before, 0);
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
  select total_xp into xp_after from public.profiles where id = uid;
  opening := jsonb_set(opening, '{account_xp}', to_jsonb(greatest(coalesce(xp_after, xp_before) - xp_before, 0)), true);

  perform set_config('bf.inventory_crate_open', previous_inventory_setting, true);
  perform set_config('bf.defer_crate_state', previous_deferred_state, true);

  openings := jsonb_build_array(opening);
  insert into public.bf_crate_inventory_opens(user_id, request_id, crate_key, quantity, openings)
  values (uid, p_request, p_crate, 1, openings);

  select jsonb_build_object(
    'balance', coalesce((select balance from public.bf_wallets where user_id = uid), 0),
    'fusion_cells', coalesce((select fusion_cells from public.bf_care_wallets where user_id = uid), 0),
    'crate_key', p_crate,
    'crate_stock', coalesce((select quantity from public.bf_crate_inventory where user_id = uid and crate_key = p_crate), 0),
    'server_time', clock_timestamp()
  ) into quick_state;
  return jsonb_build_object(
    'state', case when p_include_state then public.bf_economy_state() else '{}'::jsonb end,
    'quick_state', quick_state,
    'opening', opening,
    'openings', openings,
    'change', jsonb_build_object('kind', 'crate_open', 'amount', 0, 'already_applied', false)
  );
end
$function$;

create or replace function public.bf_open_crate_inventory(
  p_request uuid,
  p_quantity integer,
  p_crate text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  old public.bf_crate_inventory_opens;
  stock integer;
  cfg jsonb;
  i integer;
  child uuid;
  res jsonb;
  opening jsonb;
  openings jsonb := '[]';
  previous_setting text;
  previous_deferred_state text;
  xp_before bigint;
  xp_after bigint;
begin
  if uid is null then raise exception 'Sign in to open crates'; end if;
  if p_request is null or p_quantity not between 1 and 11 then raise exception 'Choose 1 to 11 crates'; end if;
  if p_crate in ('mythic_plus', 'unique') then raise exception 'Open special Ranked crates on the Ranked page'; end if;
  perform pg_advisory_xact_lock(hashtextextended('economy:' || uid, 0));
  select * into old from public.bf_crate_inventory_opens where user_id = uid and request_id = p_request;
  if found then
    if old.quantity <> p_quantity or old.crate_key <> p_crate then raise exception 'This open request has different details'; end if;
    return jsonb_build_object('state', public.bf_economy_state(), 'opening', old.openings->(p_quantity-1),
      'openings', old.openings, 'change', jsonb_build_object('kind', 'crate_open', 'amount', 0, 'already_applied', true));
  end if;
  cfg := public.bf_crate_config(p_crate);
  if not coalesce((cfg->>'available')::boolean, false) then raise exception '%', cfg->>'unavailable_reason'; end if;
  select total_xp into xp_before from public.profiles where id = uid for update;
  xp_before := coalesce(xp_before, 0);
  select quantity into stock from public.bf_crate_inventory where user_id = uid and crate_key = p_crate for update;
  if coalesce(stock, 0) < p_quantity then raise exception 'Not enough unopened crates of this type'; end if;
  update public.bf_crate_inventory set quantity = quantity - p_quantity, updated_at = clock_timestamp()
   where user_id = uid and crate_key = p_crate;
  previous_setting := coalesce(current_setting('bf.inventory_crate_open', true), '');
  previous_deferred_state := coalesce(current_setting('bf.defer_crate_state', true), '');
  perform set_config('bf.defer_crate_state', uid::text, true);
  perform set_config('bf.inventory_crate_open', uid::text, true);
  for i in 1..p_quantity loop
    child := md5('beast-fusion-open-inventory:' || uid || ':' || p_request || ':' || i)::uuid;
    res := public.bf_economy_action('buy_crate', jsonb_build_object('request_id', child, 'crate', p_crate));
    if res->'opening' is null or res->'opening' = 'null'::jsonb then raise exception 'Crate opening did not produce a receipt'; end if;
    select total_xp into xp_after from public.profiles where id = uid;
    opening := jsonb_set(res->'opening', '{account_xp}', to_jsonb(greatest(coalesce(xp_after, xp_before) - xp_before, 0)), true);
    openings := openings || jsonb_build_array(opening);
    xp_before := coalesce(xp_after, xp_before);
  end loop;
  perform set_config('bf.inventory_crate_open', previous_setting, true);
  perform set_config('bf.defer_crate_state', previous_deferred_state, true);
  insert into public.bf_crate_inventory_opens(user_id, request_id, crate_key, quantity, openings)
   values (uid, p_request, p_crate, p_quantity, openings);
  return jsonb_build_object('state', public.bf_economy_state(), 'opening', openings->(p_quantity-1), 'openings', openings,
   'change', jsonb_build_object('kind', 'crate_open', 'amount', 0, 'already_applied', false));
end
$function$;
