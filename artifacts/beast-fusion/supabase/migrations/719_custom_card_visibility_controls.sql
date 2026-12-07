begin;
set local lock_timeout = '5s';

-- Only approved custom cards that their creator has made public belong in the
-- shared Bestiary. Keep the older RPC overloads as compatibility wrappers so
-- every caller receives the same visibility filtering.
create or replace function public.bf_bestiary(
  p_sort_by text,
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
  if coalesce(p_sort_by, '') not in ('catalog', 'newest')
    or p_kind not in ('animal', 'fusion', 'custom')
    or p_page_size is null or p_page_size not in (20, 30, 40)
    or p_page is null or p_page < 0 or p_page > 100000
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
      s.image_path shared_image_path, a.created_at sort_at
    from public.bf_animal_catalog a
    left join public.bf_discoveries m on m.kind = 'mythical' and m.animal_id = a.id
    left join public.bf_shared_defaults s on s.identity = 'animal:' || a.id::text
    where p_kind in ('animal', 'custom')
    union all
    select f.identity, f.identity, coalesce(s.name, f.name), f.element, f.secondary_element, f.tertiary_element,
      f.power, f.rarity, f.species, f.art_seed, 'Fusion', false, f.recipe,
      f.founder_username, f.discovered_at, m.founder_username, m.discovered_at, s.image_path, f.discovered_at
    from public.bf_discoveries f
    left join public.bf_discoveries m on m.kind = 'mythical' and m.identity = f.identity
    left join public.bf_shared_defaults s on s.identity = f.identity
    where p_kind = 'fusion' and f.kind = 'fusion'
  ), filtered as (
    select * from items
    where not public.bf_catalog_retired(identity)
      and (p_kind <> 'custom' or is_custom)
      and (
        not is_custom
        or exists (
          select 1
          from public.bf_custom_public_card_details cd
          join public.bf_ranked_custom_requests request on request.id = cd.request_id
          where cd.catalog_id::text = items.id
            and request.status = 'approved'
            and request.is_public
        )
      )
      and (
        not (select art_only from public.bf_catalog_presentation where singleton)
        or nullif(trim(shared_image_path), '') is not null
      )
      and name ilike pattern
      and (p_element is null or element = p_element or secondary_element = p_element or tertiary_element = p_element)
      and (p_rarity is null or rarity = p_rarity)
  ), page as (
    select * from filtered
    order by
      case when p_sort_by = 'newest' then sort_at end desc nulls last,
      name, id
    limit p_page_size offset p_page * p_page_size
  )
  select (select count(*) from filtered),
    coalesce((select jsonb_agg(to_jsonb(page) - 'sort_at') from page), '[]'::jsonb)
    into total, entries;

  return jsonb_build_object(
    'entries', entries, 'total', total, 'kind', p_kind,
    'art_only', (select art_only from public.bf_catalog_presentation where singleton)
  );
end
$function$;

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
begin
  return public.bf_bestiary('catalog', p_page_size, p_kind, p_search, p_element, p_rarity, p_page);
end
$function$;

create or replace function public.bf_bestiary(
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
begin
  return public.bf_bestiary('catalog', 40, p_kind, p_search, p_element, p_rarity, p_page);
end
$function$;

revoke all on function public.bf_bestiary(text, integer, text, text, text, text, integer) from public, anon;
grant execute on function public.bf_bestiary(text, integer, text, text, text, text, integer) to authenticated;
revoke all on function public.bf_bestiary(integer, text, text, text, text, integer) from public, anon;
grant execute on function public.bf_bestiary(integer, text, text, text, text, integer) to authenticated;
revoke all on function public.bf_bestiary(text, text, text, text, integer) from public, anon;
grant execute on function public.bf_bestiary(text, text, text, text, integer) to authenticated;

-- An exclusive creator-owned custom card must not become an explicitly
-- selectable public reward merely because it shares the exclusive-card view.
create or replace view public.bf_crate_exclusive_card_options as
select
  a.id,
  a.name,
  a.element,
  a.power,
  a.rarity,
  a.species,
  a.art_seed,
  a.scientific_name,
  a.source_url,
  d.image_path,
  d.exclusive,
  d.retired,
  exists (
    select 1
    from public.bf_custom_public_card_details custom
    join public.bf_ranked_custom_requests request on request.id = custom.request_id
    where custom.catalog_id = a.id
      and request.status = 'approved'
      and request.is_public
  ) as is_public_custom,
  (
    d.exclusive
    and not d.retired
    and (
      exists (select 1 from public.bf_active_animal_catalog active where active.id = a.id)
      or exists (
        select 1
        from public.bf_custom_public_card_details custom
        join public.bf_ranked_custom_requests request on request.id = custom.request_id
        where custom.catalog_id = a.id
          and request.status = 'approved'
          and request.is_public
      )
    )
    and (
      not coalesce((select p.art_only from public.bf_catalog_presentation p where p.singleton), false)
      or nullif(btrim(d.image_path), '') is not null
    )
  ) as eligible
from public.bf_animal_catalog a
join public.bf_shared_defaults d on d.identity = 'animal:' || a.id::text
where d.exclusive
   or exists (
     select 1 from public.bf_crate_types crate
     where a.id = any (crate.exclusive_card_ids)
   );
revoke all on public.bf_crate_exclusive_card_options from public, anon, authenticated;

create or replace function public.bf_custom_card_visibility(p_card_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  public_value boolean;
begin
  if uid is null then raise exception 'Sign in to manage custom cards'; end if;
  select request.is_public into public_value
  from public.cards card
  join public.bf_ranked_custom_requests request
    on request.card_id = card.id
   and request.user_id = uid
   and request.status = 'approved'
  where card.id = p_card_id
    and card.owner_id = uid;

  if not found then
    return jsonb_build_object('can_manage', false, 'is_public', false);
  end if;
  return jsonb_build_object('can_manage', true, 'is_public', public_value);
end
$function$;

create or replace function public.bf_set_custom_card_visibility(p_card_id uuid, p_is_public boolean)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  owner_card public.cards;
  request_row public.bf_ranked_custom_requests;
  custom_catalog_id uuid;
  identity_value text;
begin
  if uid is null then raise exception 'Sign in to manage custom cards'; end if;
  if p_card_id is null or p_is_public is null then raise exception 'Choose a valid custom card visibility setting'; end if;

  select * into owner_card
  from public.cards
  where id = p_card_id and owner_id = uid
  for update;
  if owner_card.id is null then raise exception 'This custom card is not in your collection'; end if;

  select * into request_row
  from public.bf_ranked_custom_requests
  where card_id = owner_card.id
    and user_id = uid
    and status = 'approved'
  for update;
  if request_row.id is null then
    raise exception 'Only the creator of an approved custom card can change its visibility';
  end if;

  select details.catalog_id into custom_catalog_id
  from public.bf_custom_public_card_details details
  where details.request_id = request_row.id
  for update;

  if p_is_public then
    if custom_catalog_id is null then
      if owner_card.source_catalog_id is not null then
        raise exception 'This custom card is linked to an unexpected catalog entry';
      end if;

      insert into public.bf_animal_catalog(name, element, power, rarity, species, art_seed)
      values(
        request_row.name, request_row.element, request_row.power, request_row.rarity,
        request_row.name, hashtext(request_row.id::text) & 2147483647
      )
      returning id into custom_catalog_id;
      identity_value := 'animal:' || custom_catalog_id::text;

      insert into public.bf_shared_defaults(identity, name, image_path, element, power, rarity, exclusive)
      values(identity_value, request_row.name, request_row.image_path, request_row.element,
        request_row.power, request_row.rarity, false)
      on conflict (identity) do update
        set name = excluded.name,
            image_path = excluded.image_path,
            element = excluded.element,
            power = excluded.power,
            rarity = excluded.rarity,
            exclusive = false;

      insert into public.bf_custom_public_card_details(
        catalog_id, request_id, description, secondary_element, tertiary_element, crop_x, crop_y
      )
      values(custom_catalog_id, request_row.id, coalesce(request_row.description, owner_card.description, ''),
        request_row.secondary_element, request_row.tertiary_element, request_row.crop_x, request_row.crop_y)
      on conflict (catalog_id) do update
        set request_id = excluded.request_id,
            description = excluded.description,
            secondary_element = excluded.secondary_element,
            tertiary_element = excluded.tertiary_element,
            crop_x = excluded.crop_x,
            crop_y = excluded.crop_y;

      identity_value := 'animal:' || custom_catalog_id::text;
      update public.cards
      set source_catalog_id = custom_catalog_id,
          discovery_identity = identity_value,
          shared_name = request_row.name,
          shared_image_path = request_row.image_path,
          description = coalesce(owner_card.description, request_row.description, ''),
          secondary_element = request_row.secondary_element,
          tertiary_element = request_row.tertiary_element,
          crop_x = request_row.crop_x,
          crop_y = request_row.crop_y
      where id = owner_card.id and owner_id = uid
      returning * into owner_card;
      perform public.bf_record_discovery(owner_card, owner_card.created_at);
    else
      identity_value := 'animal:' || custom_catalog_id::text;
      insert into public.bf_shared_defaults(identity, name, image_path, element, power, rarity, exclusive)
      values(identity_value, request_row.name, request_row.image_path, request_row.element,
        request_row.power, request_row.rarity, false)
      on conflict (identity) do update
        set name = excluded.name,
            image_path = excluded.image_path,
            element = excluded.element,
            power = excluded.power,
            rarity = excluded.rarity,
            exclusive = false;
      update public.bf_custom_public_card_details details
      set description = coalesce(request_row.description, owner_card.description, ''),
          secondary_element = request_row.secondary_element,
          tertiary_element = request_row.tertiary_element,
          crop_x = request_row.crop_x,
          crop_y = request_row.crop_y
      where details.catalog_id = custom_catalog_id and details.request_id = request_row.id;
      update public.cards
      set source_catalog_id = custom_catalog_id,
          discovery_identity = identity_value,
          shared_name = request_row.name,
          shared_image_path = request_row.image_path
      where id = owner_card.id and owner_id = uid;
    end if;
  elsif custom_catalog_id is not null then
    update public.bf_shared_defaults
    set exclusive = true
    where identity = 'animal:' || custom_catalog_id::text;
  end if;

  update public.bf_ranked_custom_requests
  set is_public = p_is_public
  where id = request_row.id;

  return jsonb_build_object('can_manage', true, 'is_public', p_is_public);
end
$function$;

revoke all on function public.bf_custom_card_visibility(uuid) from public, anon;
grant execute on function public.bf_custom_card_visibility(uuid) to authenticated;
revoke all on function public.bf_set_custom_card_visibility(uuid, boolean) from public, anon;
grant execute on function public.bf_set_custom_card_visibility(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
