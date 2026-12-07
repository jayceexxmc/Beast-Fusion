begin;

-- Keep future public approvals valid against the catalog's required art_seed.
do $approval_patch$
declare
  definition text;
  anchor text;
  replacement text;
begin
  definition:=pg_get_functiondef('public.bf_ranked_custom_review(uuid,boolean,text)'::regprocedure);
  anchor:=$sql$insert into public.bf_animal_catalog(name,element,power,rarity,species)
      values(r.name,r.element,r.power,r.rarity,r.name) returning * into animal;$sql$;
  replacement:=$sql$insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
      values(r.name,r.element,r.power,r.rarity,r.name,hashtext(r.id::text) & 2147483647)
      returning * into animal;$sql$;
  if position(anchor in definition)>0 then
    execute replace(definition,anchor,replacement);
  elsif position('hashtext(r.id::text) & 2147483647' in definition)=0 then
    raise exception 'Custom-card approval catalog insert changed; inspect bf_ranked_custom_review';
  end if;
end
$approval_patch$;

-- Approved voucher cards that were originally creator-only never received a
-- shared catalog identity. Publish each approved request into the same public
-- catalog structures used by the normal public-approval path.
do $migration$
declare
  request_row public.bf_ranked_custom_requests;
  owner_card public.cards;
  custom_animal public.bf_animal_catalog;
  identity_value text;
  description_value text;
begin
  for request_row in
    select *
    from public.bf_ranked_custom_requests
    where status='approved' and not is_public
    order by id
    for update
  loop
    if request_row.user_id is null or request_row.card_id is null then
      raise exception 'Approved custom-card request % has no owner or card',request_row.id;
    end if;
    if nullif(trim(request_row.name),'') is null
      or nullif(trim(request_row.image_path),'') is null
      or request_row.element is null
      or request_row.power is null
      or request_row.rarity is null then
      raise exception 'Approved custom-card request % is missing public catalog details',request_row.id;
    end if;

    select * into owner_card
    from public.cards
    where id=request_row.card_id and owner_id=request_row.user_id
    for update;
    if owner_card.id is null then
      raise exception 'Approved custom-card request % has no matching owned card',request_row.id;
    end if;
    if owner_card.source_catalog_id is not null then
      raise exception 'Approved custom-card request % is already linked to a catalog animal',request_row.id;
    end if;

    description_value:=coalesce(request_row.description,owner_card.description,'');
    insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
    values(request_row.name,request_row.element,request_row.power,request_row.rarity,
      request_row.name,hashtext(request_row.id::text) & 2147483647)
    returning * into custom_animal;
    identity_value:='animal:'||custom_animal.id::text;

    insert into public.bf_shared_defaults(identity,name,image_path,element,power,rarity,exclusive)
    values(identity_value,request_row.name,request_row.image_path,request_row.element,
      request_row.power,request_row.rarity,false);
    insert into public.bf_custom_public_card_details(
      catalog_id,request_id,description,secondary_element,tertiary_element,crop_x,crop_y
    )
    values(custom_animal.id,request_row.id,description_value,
      request_row.secondary_element,request_row.tertiary_element,
      request_row.crop_x,request_row.crop_y);

    -- Preserve the existing card ID and any player-specific art while attaching
    -- it to the newly shared identity and restoring the approved custom details.
    update public.cards
    set source_catalog_id=custom_animal.id,
        discovery_identity=identity_value,
        shared_name=request_row.name,
        shared_image_path=request_row.image_path,
        description=coalesce(owner_card.description,description_value),
        secondary_element=request_row.secondary_element,
        tertiary_element=request_row.tertiary_element,
        crop_x=request_row.crop_x,
        crop_y=request_row.crop_y
    where id=owner_card.id and owner_id=request_row.user_id;
    select * into owner_card from public.cards where id=request_row.card_id;
    perform public.bf_record_discovery(owner_card,owner_card.created_at);

    update public.bf_ranked_custom_requests
    set is_public=true
    where id=request_row.id and status='approved';
  end loop;

  if exists(
    select 1 from public.bf_ranked_custom_requests
    where status='approved' and not is_public
  ) then
    raise exception 'Some approved custom cards could not be published';
  end if;
end
$migration$;

notify pgrst,'reload schema';
commit;
