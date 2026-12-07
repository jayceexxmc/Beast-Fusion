begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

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
    or p_kind not in ('animal', 'fusion', 'custom', 'fakimal')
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
      s.image_path shared_image_path, a.created_at sort_at,
      null::text fakimal_still_art_path, null::text fakimal_animated_art_path
    from public.bf_animal_catalog a
    left join public.bf_discoveries m on m.kind = 'mythical' and m.animal_id = a.id
    left join public.bf_shared_defaults s on s.identity = 'animal:' || a.id::text
    where p_kind in ('animal', 'custom')
    union all
    select f.identity, f.identity, coalesce(s.name, f.name), f.element, f.secondary_element, f.tertiary_element,
      f.power, f.rarity, f.species, f.art_seed, 'Fusion', false, f.recipe,
      f.founder_username, f.discovered_at, m.founder_username, m.discovered_at, s.image_path, f.discovered_at,
      null::text, null::text
    from public.bf_discoveries f
    left join public.bf_discoveries m on m.kind = 'mythical' and m.identity = f.identity
    left join public.bf_shared_defaults s on s.identity = f.identity
    where p_kind = 'fusion' and f.kind = 'fusion'
    union all
    select f.id::text, 'fakimal:' || f.id::text, f.name, f.element,
      f.secondary_element, f.tertiary_element, f.power, f.rarity, null::text,
      hashtext(f.id::text), 'Fakimal', false, null::jsonb, null::text,
      null::timestamptz, null::text, null::timestamptz,
      coalesce(f.still_image_path, f.animated_image_path, f.image_path), f.created_at,
      case
        when f.still_image_path is not null then 'shared:' || f.still_image_path
        when f.image_path is not null
          and lower(f.image_path) not like '%.gif'
          and lower(f.image_path) not like '%.mp4' then 'shared:' || f.image_path
        else null
      end,
      case
        when f.animated_image_path is not null then 'shared:' || f.animated_image_path
        when f.image_path is not null
          and (lower(f.image_path) like '%.gif' or lower(f.image_path) like '%.mp4') then 'shared:' || f.image_path
        else null
      end
    from public.bf_fakimal_catalog f
    where p_kind = 'fakimal'
  ), filtered as (
    select * from items
    where case when p_kind = 'fakimal' then true else not public.bf_catalog_retired(identity) end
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

revoke all on function public.bf_bestiary(text, integer, text, text, text, text, integer) from public, anon;
grant execute on function public.bf_bestiary(text, integer, text, text, text, text, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
