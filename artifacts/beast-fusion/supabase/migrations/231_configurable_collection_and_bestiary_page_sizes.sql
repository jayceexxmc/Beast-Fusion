begin;
set local lock_timeout = '5s';

create or replace function public.bf_bestiary(
  p_page_size integer,
  p_kind text default 'animal',
  p_search text default '',
  p_element text default null,
  p_rarity text default null,
  p_page integer default 0
)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  entries jsonb;
  total bigint;
  pattern text;
begin
  if auth.uid() is null then raise exception 'Sign in to view the Bestiary'; end if;
  if p_kind not in ('animal', 'fusion')
    or p_page_size is null or p_page_size not in (20, 30, 40)
    or p_page < 0 or p_page > 100000
    or length(p_search) > 100 then
    raise exception 'Invalid Bestiary filter';
  end if;

  pattern := '%' || replace(replace(coalesce(p_search, ''), '%', ''), '_', '') || '%';
  with items as (
    select a.id::text id, 'animal:' || a.id::text identity, coalesce(s.name, a.name) name,
      a.element, null::text secondary_element, null::text tertiary_element,
      a.power, a.rarity, a.species, a.art_seed, 'Animal'::text category, null::jsonb recipe,
      null::text fusion_founder_username, null::timestamptz fusion_discovered_at,
      m.founder_username mythical_founder_username, m.discovered_at mythical_discovered_at, s.image_path shared_image_path
    from public.bf_animal_catalog a
    left join public.bf_discoveries m on m.kind = 'mythical' and m.animal_id = a.id
    left join public.bf_shared_defaults s on s.identity = 'animal:' || a.id::text
    where p_kind = 'animal'
    union all
    select f.identity, f.identity, coalesce(s.name, f.name), f.element, f.secondary_element, f.tertiary_element,
      f.power, f.rarity, f.species, f.art_seed, 'Fusion', f.recipe,
      f.founder_username, f.discovered_at, m.founder_username, m.discovered_at, s.image_path
    from public.bf_discoveries f
    left join public.bf_discoveries m on m.kind = 'mythical' and m.identity = f.identity
    left join public.bf_shared_defaults s on s.identity = f.identity
    where p_kind = 'fusion' and f.kind = 'fusion'
  ), filtered as (
    select * from items
    where not public.bf_catalog_retired(identity)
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
$$;

create or replace function public.bf_variant_catalog(
  p_page_size integer,
  p_parent text default null,
  p_search text default '',
  p_page integer default 0
)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  pattern text := '%' || replace(replace(coalesce(p_search, ''), '%', ''), '_', '') || '%';
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  if p_page_size is null or p_page_size not in (20, 30, 40)
    or p_page is null or p_page < 0 or p_page > 100000
    or length(p_search) > 100 then
    raise exception 'Invalid variant filter';
  end if;
  return jsonb_build_object(
    'standalone_cards', true,
    'total', (
      select count(*) from public.bf_card_variants v
      where (v.active or public.bf_is_admin())
        and (
          p_parent is null
          or (p_parent = '__standalone__' and v.parent_identity is null)
          or (p_parent <> '__standalone__' and v.parent_identity = p_parent)
        )
        and (
          v.parent_identity is null or not public.bf_catalog_retired(v.parent_identity)
          or (p_parent is not null and p_parent <> '__standalone__' and (
            public.bf_is_admin() or exists (
              select 1 from public.bf_variant_ownership o
              join public.bf_card_variants owned on owned.id = o.variant_id
              where o.user_id = auth.uid() and owned.parent_identity = v.parent_identity
            )
          ))
        )
        and v.label ilike pattern
    ),
    'entries', (
      select coalesce(jsonb_agg(public.bf_variant_info(x.id) order by x.label, x.id), '[]')
      from (
        select v.id, v.label from public.bf_card_variants v
        where (v.active or public.bf_is_admin())
          and (
            p_parent is null
            or (p_parent = '__standalone__' and v.parent_identity is null)
            or (p_parent <> '__standalone__' and v.parent_identity = p_parent)
          )
          and (
            v.parent_identity is null or not public.bf_catalog_retired(v.parent_identity)
            or (p_parent is not null and p_parent <> '__standalone__' and (
              public.bf_is_admin() or exists (
                select 1 from public.bf_variant_ownership o
                join public.bf_card_variants owned on owned.id = o.variant_id
                where o.user_id = auth.uid() and owned.parent_identity = v.parent_identity
              )
            ))
          )
          and v.label ilike pattern
        order by v.label, v.id
        limit p_page_size offset p_page * p_page_size
      ) x
    )
  );
end
$$;

revoke all on function public.bf_bestiary(integer, text, text, text, text, integer) from public, anon;
grant execute on function public.bf_bestiary(integer, text, text, text, text, integer) to authenticated;
revoke all on function public.bf_variant_catalog(integer, text, text, integer) from public, anon;
grant execute on function public.bf_variant_catalog(integer, text, text, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
