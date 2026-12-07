begin;
do $$
declare definition text:=pg_get_functiondef('public.bf_catalog_memory_snapshot()'::regprocedure);
begin
  if position('allowed_card_ids as materialized' in definition)>0 then return;end if;
  if position('left join public.bf_crate_exclusive_card_options e on e.id=a.id' in definition)=0 then
    raise exception 'Unexpected catalog snapshot definition';
  end if;
  definition:=replace(definition,'with animal_rows as materialized(',$body$with allowed_card_ids as materialized(
    select distinct unnest(exclusive_card_ids) id from public.bf_crate_types
  ), animal_rows as materialized($body$);
  definition:=replace(definition,$body$coalesce(e.eligible,false) exclusive_eligible,
      coalesce(e.is_public_custom,false) public_custom,$body$,$body$coalesce(d.exclusive and not d.retired
        and (custom.catalog_id is null or (request.status='approved' and request.is_public))
        and (not coalesce((select art_only from public.bf_catalog_presentation where singleton),false)
          or nullif(btrim(d.image_path),'') is not null),false) exclusive_eligible,
      coalesce((d.exclusive or allowed.id is not null)
        and request.status='approved' and request.is_public,false) public_custom,$body$);
  definition:=replace(definition,
    'left join public.bf_crate_exclusive_card_options e on e.id=a.id',
    'left join public.bf_ranked_custom_requests request on request.id=custom.request_id
    left join allowed_card_ids allowed on allowed.id=a.id');
  execute definition;
end $$;
notify pgrst,'reload schema';
commit;
