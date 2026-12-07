begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

create or replace function public.bf_admin_update_animal(
  p_identity text,
  p_element text,
  p_power integer,
  p_rarity text,
  p_exclusive boolean,
  p_update_stats boolean,
  p_complex_ability_id text
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  result jsonb:='{"updated_cards":0}'::jsonb;
  ability_cards integer:=0;
  animal_id uuid;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  if p_update_stats is null or p_exclusive is null then raise exception 'Choose valid animal settings'; end if;

  if p_update_stats then
    if p_element is null or p_power is null or p_rarity is null then raise exception 'Provide all animal stats to update'; end if;
    result:=public.bf_admin_update_card(p_identity,p_element,p_power,p_rarity);
  elsif p_element is not null or p_power is not null or p_rarity is not null then
    raise exception 'Animal stats must be omitted when no stat update was requested';
  end if;

  if p_complex_ability_id is not null then
    if p_identity is null or p_identity !~ '^animal:[0-9a-fA-F-]{36}$'
      or not exists(select 1 from public.bf_complex_ability_catalog where id=p_complex_ability_id) then
      raise exception 'Choose a valid Complex Mode ability for this animal';
    end if;
    animal_id:=substring(p_identity from 8)::uuid;
    update public.bf_animal_catalog
      set complex_ability_id=p_complex_ability_id
      where id=animal_id and complex_ability_id is distinct from p_complex_ability_id;
    if not found and not exists(select 1 from public.bf_animal_catalog where id=animal_id) then
      raise exception 'This animal is no longer in the catalog';
    end if;

    perform set_config('bf.complex_ability_migration','on',true);
    update public.cards
      set complex_ability_id=p_complex_ability_id
      where category='Animal'
        and source_catalog_id=animal_id
        and complex_ability_id is distinct from p_complex_ability_id;
    get diagnostics ability_cards=row_count;
  end if;

  perform public.bf_admin_set_animal_exclusive(p_identity,p_exclusive);
  return result || jsonb_build_object(
    'exclusive',p_exclusive,
    'complex_ability_id',p_complex_ability_id,
    'ability_cards_updated',ability_cards
  );
end
$$;

revoke all on function public.bf_admin_update_animal(text,text,integer,text,boolean,boolean,text) from public,anon,authenticated;
grant execute on function public.bf_admin_update_animal(text,text,integer,text,boolean,boolean,text) to authenticated;

-- Keep the existing six-argument client contract working for older callers.
create or replace function public.bf_admin_update_animal(
  p_identity text,p_element text,p_power integer,p_rarity text,p_exclusive boolean,p_update_stats boolean
) returns jsonb
language sql security definer set search_path=public,pg_temp as $$
  select public.bf_admin_update_animal(
    p_identity,p_element,p_power,p_rarity,p_exclusive,p_update_stats,null::text
  );
$$;
revoke all on function public.bf_admin_update_animal(text,text,integer,text,boolean,boolean) from public,anon,authenticated;
grant execute on function public.bf_admin_update_animal(text,text,integer,text,boolean,boolean) to authenticated;

create or replace function public.bf_admin_create_animal(p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  exclusive_value boolean:=false;
  ability_id text;
  result jsonb;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  if jsonb_typeof(p_payload) is distinct from 'object'
    or (p_payload?'exclusive' and jsonb_typeof(p_payload->'exclusive') is distinct from 'boolean')
    or (p_payload?'complex_ability_id' and jsonb_typeof(p_payload->'complex_ability_id') not in ('string','null')) then
    raise exception 'Invalid animal card settings';
  end if;

  exclusive_value:=coalesce((p_payload->>'exclusive')::boolean,false);
  ability_id:=nullif(trim(coalesce(p_payload->>'complex_ability_id','')),'');
  if ability_id is not null and not exists(select 1 from public.bf_complex_ability_catalog where id=ability_id) then
    raise exception 'Choose a valid Complex Mode ability';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('bf-catalog-presentation',0));
  result:=public.bf_admin_action('create_animal',p_payload-'exclusive'-'complex_ability_id');
  if ability_id is not null then
    perform public.bf_admin_update_animal(
      result->>'identity',null,null,null,exclusive_value,false,ability_id
    );
  elsif exclusive_value then
    perform public.bf_admin_set_animal_exclusive(result->>'identity',true);
  end if;
  return result || jsonb_build_object(
    'exclusive',exclusive_value,
    'complex_ability_id',coalesce(ability_id,(
      select complex_ability_id from public.bf_animal_catalog
      where id=substring(result->>'identity' from 8)::uuid
    ))
  );
end
$$;
revoke all on function public.bf_admin_create_animal(jsonb) from public,anon,authenticated;
grant execute on function public.bf_admin_create_animal(jsonb) to authenticated;

create or replace function public.bf_admin_catalog_filtered_sorted(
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
     or p_sort is null or p_sort not in('name','newest','newest_art') then
    raise exception 'Invalid catalog filter';
  end if;
  if p_element is not null and p_element not in('Air','Water','Earth') then
    raise exception 'Choose a valid element filter';
  end if;
  if p_rarity is not null and p_rarity not in('common','uncommon','rare','epic','legendary','mythical') then
    raise exception 'Choose a valid rarity filter';
  end if;
  if p_kind<>'animal' and (p_element is not null or p_rarity is not null or p_sort<>'name') then
    raise exception 'Element, rarity and newest-art filters are only available for animals';
  end if;
  pattern:='%'||replace(replace(coalesce(p_search,''),'%',''),'_','')||'%';
  with items as(
    select a.id::text id,'animal:'||a.id::text identity,a.name,a.element,null::text secondary_element,
      a.power,a.rarity,a.art_seed,'Animal'::text category,a.created_at,a.species,a.scientific_name,
      a.complex_ability_id
    from public.bf_animal_catalog a where p_kind='animal'
    union all
    select f.id::text,f.identity,f.name,f.element,f.secondary_element,f.power,f.rarity,f.art_seed,
      'Fusion',f.discovered_at,f.species,null::text,null::text
    from public.bf_discoveries f where p_kind='fusion' and f.kind='fusion'
    union all
    select s.identity,s.identity,s.name,s.element,null::text,s.power,'common',null::integer,
      'Animal',null::timestamptz,s.name,null::text,null::text
    from public.bf_starter_species s where p_kind='starter'
  ),filtered as(
    select i.id,i.identity,coalesce(s.name,i.name) name,coalesce(s.element,i.element) element,
      i.secondary_element,coalesce(s.power,i.power) power,coalesce(s.rarity,i.rarity) rarity,
      i.art_seed,i.category,s.image_path shared_image_path,coalesce(s.retired,false) retired,
      coalesce(s.exclusive,false) exclusive,i.created_at,i.species,i.scientific_name,s.art_uploaded_at,
      i.complex_ability_id
    from items i left join public.bf_shared_defaults s using(identity)
    where coalesce(s.retired,false)=p_retired
      and coalesce(s.name,i.name) ilike pattern
      and (p_element is null or coalesce(s.element,i.element)=p_element)
      and (p_rarity is null or coalesce(s.rarity,i.rarity)=p_rarity)
  ),page as(
    select * from filtered
    order by
      case when p_sort='newest_art' then art_uploaded_at end desc nulls last,
      case when p_sort='newest' then created_at end desc nulls last,
      name,id
    limit 40 offset p_page*40
  )
  select (select count(*) from filtered),
    coalesce((select jsonb_agg(to_jsonb(page) order by
      case when p_sort='newest_art' then page.art_uploaded_at end desc nulls last,
      case when p_sort='newest' then page.created_at end desc nulls last,
      page.name,page.id
    ) from page),'[]'::jsonb)
  into total,result;
  return jsonb_build_object('entries',result,'total',total);
end
$$;
revoke all on function public.bf_admin_catalog_filtered_sorted(text,text,integer,boolean,text,text,text) from public,anon,authenticated;
grant execute on function public.bf_admin_catalog_filtered_sorted(text,text,integer,boolean,text,text,text) to authenticated;

create or replace function public.bf_admin_commons_art_catalog(
  p_search text default '',
  p_page integer default 0,
  p_missing_only boolean default true
) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb; total bigint; pattern text;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  if p_page is null or p_page<0 or p_page>100000
     or p_missing_only is null or length(coalesce(p_search,''))>100 then
    raise exception 'Invalid art catalog filter';
  end if;
  pattern:='%'||replace(replace(coalesce(p_search,''),'%',''),'_','')||'%';
  with all_entries as (
    select a.id::text id,'animal:'||a.id::text identity,
      coalesce(s.name,a.name) name,a.species,a.scientific_name,a.element,
      coalesce(s.rarity,a.rarity) rarity,coalesce(s.power,a.power) power,
      a.complex_ability_id,coalesce(s.exclusive,false) exclusive,
      s.image_path shared_image_path,
      case when src.identity is null then null else jsonb_build_object(
        'source_provider',src.source_provider,
        'file_title',src.file_title,'artist',src.artist,'license_name',src.license_name,
        'license_url',src.license_url,'source_page_url',src.source_page_url,
        'source_image_url',src.source_image_url,'imported_at',src.imported_at
      ) end attribution
    from public.bf_animal_catalog a
    left join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
    left join public.bf_commons_art_attributions src on src.identity='animal:'||a.id::text
    where coalesce(s.retired,false)=false
      and (not p_missing_only or nullif(s.image_path,'') is null)
      and (
        p_search='animal:'||a.id::text
        or coalesce(s.name,a.name) ilike pattern
        or a.species ilike pattern
        or coalesce(a.scientific_name,'') ilike pattern
      )
  ), page_entries as (
    select * from all_entries order by name,id limit 40 offset p_page*40
  )
  select (select count(*) from all_entries),
    coalesce((select jsonb_agg(to_jsonb(page_entries)) from page_entries),'[]'::jsonb)
  into total,result;
  return jsonb_build_object('entries',result,'total',total);
end $$;
revoke all on function public.bf_admin_commons_art_catalog(text,integer,boolean) from public,anon;
grant execute on function public.bf_admin_commons_art_catalog(text,integer,boolean) to authenticated;

notify pgrst,'reload schema';
commit;
