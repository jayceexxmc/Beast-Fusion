begin;
-- Serialize rows only once with json (not repeated jsonb object construction).
-- Node reconstructs animal admin entries from the same cached animal rows.
-- Narrow ordered identity arrays retain PostgreSQL's exact collation/timestamps.
create or replace function public.bf_catalog_memory_snapshot_compact()
returns json language sql stable security definer set search_path=public,pg_temp as $$
  with allowed_card_ids as materialized(
    select distinct unnest(exclusive_card_ids) id from public.bf_crate_types
  ), animal_rows as(
    select a.id,a.name,a.element,a.power,a.rarity,a.species,a.art_seed,a.scientific_name,a.source_url,
      coalesce(d.retired,false) retired,coalesce(d.exclusive,false) exclusive,
      nullif(btrim(d.image_path),'') is not null has_art,
      custom.catalog_id is not null custom,
      custom.catalog_id is null or d.identity is not null listed,
      coalesce(d.exclusive and not d.retired
        and (custom.catalog_id is null or (request.status='approved' and request.is_public))
        and (not coalesce((select art_only from public.bf_catalog_presentation where singleton),false)
          or nullif(btrim(d.image_path),'') is not null),false) exclusive_eligible,
      coalesce((d.exclusive or allowed.id is not null)
        and request.status='approved' and request.is_public,false) public_custom,
      a.complex_ability_id ability_id,
      a.created_at,d.image_path shared_image_path,d.art_uploaded_at,
      d.name name_override,d.element element_override,d.power power_override,d.rarity rarity_override,
      lower(coalesce(d.name,a.name)) admin_search_name
    from public.bf_animal_catalog a
    left join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
    left join public.bf_custom_public_card_details custom on custom.catalog_id=a.id
    left join public.bf_ranked_custom_requests request on request.id=custom.request_id
    left join allowed_card_ids allowed on allowed.id=a.id
  ), items as not materialized(
    select 'animal'::text kind,a.id::text id,'animal:'||a.id::text identity,
      a.name,a.element,null::text secondary_element,a.power,a.rarity,a.art_seed,
      'Animal'::text category,a.created_at,a.species,a.scientific_name,a.complex_ability_id
    from public.bf_animal_catalog a
    union all
    select 'fusion',f.id::text,f.identity,f.name,f.element,f.secondary_element,f.power,f.rarity,
      f.art_seed,'Fusion',f.discovered_at,f.species,null::text,null::text
    from public.bf_discoveries f where f.kind='fusion'
    union all
    select 'starter',s.identity,s.identity,s.name,s.element,null::text,s.power,'common',null::integer,
      'Animal',null::timestamptz,s.name,null::text,null::text
    from public.bf_starter_species s
  ), entries as not materialized(
    select i.kind,i.id,i.identity,coalesce(d.name,i.name) name,coalesce(d.element,i.element) element,
      i.secondary_element,coalesce(d.power,i.power) power,coalesce(d.rarity,i.rarity) rarity,
      i.art_seed,i.category,d.image_path shared_image_path,coalesce(d.retired,false) retired,
      coalesce(d.exclusive,false) exclusive,i.created_at,i.species,i.scientific_name,d.art_uploaded_at,
      i.complex_ability_id
    from items i left join public.bf_shared_defaults d using(identity)
  )
  select json_build_object(
    'revision',(select revision from public.bf_catalog_memory_revision where singleton),
    'art_only',(select art_only from public.bf_catalog_presentation where singleton),
    'animals',coalesce((select json_agg(row_to_json(a)) from animal_rows a),'[]'::json),
    'packs',coalesce((select json_agg(row_to_json(c)) from public.bf_crate_types c),'[]'::json),
    'rules',(select row_to_json(r) from public.bf_economy_rules r limit 1),
    'admin_from_animals',true,
    'admin_orders',json_build_object(
      'name',(select json_agg(kind||':'||id order by name,id) from entries),
      'newest',(select json_agg(kind||':'||id order by created_at desc nulls last,name,id) from entries),
      'art',(select json_agg(kind||':'||id order by art_uploaded_at desc nulls last,name,id) from entries)
    ),
    'admin',coalesce((select json_agg(json_build_object(
      'kind',e.kind,'search_name',lower(e.name),'name_rank',0,'newest_rank',0,'art_rank',0,
      'entry',to_jsonb(e)-'kind'
    )) from entries e where e.kind<>'animal'),'[]'::json)
  ) where exists(select 1 from public.bf_catalog_memory_revision where singleton and ready)
$$;
revoke all on function public.bf_catalog_memory_snapshot_compact() from public,anon,authenticated;
grant execute on function public.bf_catalog_memory_snapshot_compact() to service_role;
notify pgrst,'reload schema';
commit;
