begin;
set local lock_timeout='5s';

alter table public.bf_animal_catalog
  add column if not exists created_at timestamptz;

with first_owned_copy as (
  select source_catalog_id, min(created_at) as first_seen_at
  from public.cards
  where source_catalog_id is not null
  group by source_catalog_id
)
update public.bf_animal_catalog animal
set created_at = coalesce(first_owned_copy.first_seen_at, 'epoch'::timestamptz)
from first_owned_copy
where animal.id = first_owned_copy.source_catalog_id
  and animal.created_at is null;

update public.bf_animal_catalog
set created_at = 'epoch'::timestamptz
where created_at is null;

alter table public.bf_animal_catalog
  alter column created_at set default clock_timestamp(),
  alter column created_at set not null;

create index if not exists bf_animal_catalog_created_at
  on public.bf_animal_catalog(created_at desc, id);

create function public.bf_admin_catalog_filtered_sorted(
  p_kind text,
  p_search text,
  p_page integer,
  p_retired boolean,
  p_element text,
  p_rarity text,
  p_sort text
) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;total bigint;pattern text;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
  if p_kind is null or p_kind not in('animal','fusion','starter')
     or p_page is null or p_page<0 or p_page>100000
     or length(coalesce(p_search,''))>100 or p_retired is null
     or p_sort is null or p_sort not in('name','newest') then
    raise exception 'Invalid catalog filter';
  end if;
  if p_element is not null and p_element not in('Air','Water','Earth') then
    raise exception 'Choose a valid element filter';
  end if;
  if p_rarity is not null and p_rarity not in('common','uncommon','rare','epic','legendary','mythical') then
    raise exception 'Choose a valid rarity filter';
  end if;
  if p_kind<>'animal' and (p_element is not null or p_rarity is not null or p_sort<>'name') then
    raise exception 'Element, rarity and newest-first filters are only available for animals';
  end if;
  pattern:='%'||replace(replace(coalesce(p_search,''),'%',''),'_','')||'%';
  with items as(
    select a.id::text id,'animal:'||a.id::text identity,a.name,a.element,null::text secondary_element,a.power,a.rarity,a.art_seed,'Animal'::text category,a.created_at
    from public.bf_animal_catalog a where p_kind='animal'
    union all
    select f.id::text,f.identity,f.name,f.element,f.secondary_element,f.power,f.rarity,f.art_seed,'Fusion',f.discovered_at
    from public.bf_discoveries f where p_kind='fusion' and f.kind='fusion'
    union all
    select s.identity,s.identity,s.name,s.element,null::text,s.power,'common',null::integer,'Animal',null::timestamptz
    from public.bf_starter_species s where p_kind='starter'
  ),filtered as(
    select i.id,i.identity,coalesce(s.name,i.name) name,coalesce(s.element,i.element) element,i.secondary_element,
      coalesce(s.power,i.power) power,coalesce(s.rarity,i.rarity) rarity,i.art_seed,i.category,
      s.image_path shared_image_path,coalesce(s.retired,false) retired,coalesce(s.exclusive,false) exclusive,i.created_at
    from items i left join public.bf_shared_defaults s using(identity)
    where coalesce(s.retired,false)=p_retired
      and coalesce(s.name,i.name) ilike pattern
      and (p_element is null or coalesce(s.element,i.element)=p_element)
      and (p_rarity is null or coalesce(s.rarity,i.rarity)=p_rarity)
  ),page as(
    select * from filtered
    order by case when p_sort='newest' then created_at end desc nulls last,name,id
    limit 40 offset p_page*40
  )
  select (select count(*) from filtered),
    coalesce((select jsonb_agg(to_jsonb(page) order by
      case when p_sort='newest' then page.created_at end desc nulls last,page.name,page.id
    ) from page),'[]'::jsonb)
  into total,result;
  return jsonb_build_object('entries',result,'total',total);
end
$$;

revoke all on function public.bf_admin_catalog_filtered_sorted(text,text,integer,boolean,text,text,text) from public,anon,authenticated;
grant execute on function public.bf_admin_catalog_filtered_sorted(text,text,integer,boolean,text,text,text) to authenticated;

notify pgrst,'reload schema';
commit;
