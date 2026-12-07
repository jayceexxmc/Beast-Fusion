begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

create or replace function public.bf_roguelite_refresh_shop(p_run uuid)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $function$
declare
  r public.bf_complex_roguelite_runs;
  relic_items jsonb;
  pack_items jsonb;
  result jsonb;
  bargain_discount integer:=0;
  mythic_discount integer:=0;
  ticket_discount integer:=0;
begin
  select * into r
  from public.bf_complex_roguelite_runs
  where id=p_run
  for update;

  if exists(select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) item
    where item->>'id'='bargain_hunter') then
    bargain_discount:=5;
  end if;
  if exists(select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) item
    where item->>'id'='mythic_collector') then
    mythic_discount:=10;
  end if;
  if exists(select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) item
    where item->>'id'='golden_ticket') then
    ticket_discount:=5;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id',picked.id,
    'name',picked.name,
    'description',picked.description,
    'cost',30,
    'kind','relic',
    'purchased',false,
    'saved',picked.pinned
  ) order by picked.pinned desc,picked.id),'[]'::jsonb)
  into relic_items
  from (
    select c.id,c.name,c.description,(c.id=any(r.saved_relic_ids)) pinned
    from public.bf_complex_roguelite_relics c
    where not c.cursed
      and not exists(
        select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) owned
        where owned->>'id'=c.id
      )
    order by (c.id=any(r.saved_relic_ids)) desc,gen_random_uuid()
    limit 3
  ) picked;

  select coalesce(jsonb_agg(selected.pack_offer order by gen_random_uuid()),'[]'::jsonb)
  into pack_items
  from (
    select offers.pack_offer
    from jsonb_array_elements(jsonb_build_array(
      jsonb_build_object('id','air_pack','name','Air Pack','description','3 random Air cards · 5% Mythic, 10% Legendary chance each','cost',20-bargain_discount-ticket_discount,'base_cost',20-bargain_discount,'ticket_discount',ticket_discount>0,'kind','pack','purchased',false),
      jsonb_build_object('id','earth_pack','name','Earth Pack','description','3 random Earth cards · 5% Mythic, 10% Legendary chance each','cost',20-bargain_discount-ticket_discount,'base_cost',20-bargain_discount,'ticket_discount',ticket_discount>0,'kind','pack','purchased',false),
      jsonb_build_object('id','water_pack','name','Water Pack','description','3 random Water cards · 5% Mythic, 10% Legendary chance each','cost',20-bargain_discount-ticket_discount,'base_cost',20-bargain_discount,'ticket_discount',ticket_discount>0,'kind','pack','purchased',false),
      jsonb_build_object('id','wild_pack','name','Wild Pack','description','3 random cards · 5% Mythic, 10% Legendary chance each','cost',20-bargain_discount-ticket_discount,'base_cost',20-bargain_discount,'ticket_discount',ticket_discount>0,'kind','pack','purchased',false),
      jsonb_build_object('id','mythic_pack','name','Mythic Pack','description','3 cards, including at least 1 guaranteed Mythic','cost',80-mythic_discount-ticket_discount,'base_cost',80-mythic_discount,'ticket_discount',ticket_discount>0,'kind','pack','purchased',false),
      jsonb_build_object('id','fusion_pack','name','Fusion Pack','description','3 random shared Fusion cards · 5% Mythic, 10% Legendary chance each','cost',200-bargain_discount-ticket_discount,'base_cost',200-bargain_discount,'ticket_discount',ticket_discount>0,'kind','pack','purchased',false)
    )) as offers(pack_offer)
    order by gen_random_uuid()
    limit 3
  ) selected;

  result:=pack_items||jsonb_build_array(
    jsonb_build_object('id','draft_pack_16','name','16-card Draft Pack','description','Add 16 random cards to this run and your permanent collection.','cost',1000,'currency','coins','kind','draft_pack','purchased',false),
    jsonb_build_object('id','bonus_life','name','Bonus Life','description','Keep one more retry available · maximum 3','cost',100,'kind','upgrade','purchased',false),
    jsonb_build_object('id','turn1_draw','name','Extra Turn 1 Draw','description','Draw one additional card on Turn 1 of every battle','cost',40,'kind','upgrade','purchased',coalesce((r.upgrades->>'turn1_draw')::boolean,false)),
    jsonb_build_object('id','turn2_draw','name','Extra Turn 2 Draw','description','Draw one additional card on Turn 2 of every battle','cost',50,'kind','upgrade','purchased',coalesce((r.upgrades->>'turn2_draw')::boolean,false))
  )||relic_items;

  return result;
end
$function$;

create or replace function public.bf_roguelite_grant_shared_fusion(
  p_user uuid,
  p_rarity text default null
) returns uuid
language plpgsql
security definer
set search_path=public,pg_temp
as $function$
declare
  v_identity text;
  v_name text;
  v_element text;
  v_secondary_element text;
  v_tertiary_element text;
  v_power integer;
  v_rarity text;
  v_species text;
  v_art_seed integer;
  v_recipe jsonb;
  v_image_path text;
  v_card_id uuid;
  v_previous_grant text;
begin
  if p_user is distinct from auth.uid() then
    raise exception 'Not your Roguelite collection.';
  end if;

  select d.identity,
    coalesce(sd.name,d.name),
    coalesce(sd.fusion_elements->>'element',sd.element,d.element),
    coalesce(sd.fusion_elements->>'secondary_element',d.secondary_element),
    coalesce(sd.fusion_elements->>'tertiary_element',d.tertiary_element),
    coalesce(sd.power,d.power),
    coalesce(sd.rarity,d.rarity),
    coalesce(d.species,d.name),
    coalesce(d.art_seed,0),
    d.recipe,
    sd.image_path
  into v_identity,v_name,v_element,v_secondary_element,v_tertiary_element,
    v_power,v_rarity,v_species,v_art_seed,v_recipe,v_image_path
  from public.bf_discoveries d
  join public.bf_shared_defaults sd on sd.identity=d.identity
  join storage.objects art on art.bucket_id='catalog-art' and art.name=sd.image_path
  where d.kind='fusion'
    and not public.bf_catalog_retired(d.identity)
    and not coalesce(sd.exclusive,false)
    and nullif(btrim(sd.image_path),'') is not null
    and coalesce(sd.rarity,d.rarity) in ('common','uncommon','rare','epic','legendary','mythical')
    and (p_rarity is null or coalesce(sd.rarity,d.rarity)=p_rarity)
  order by gen_random_uuid()
  limit 1;

  if not found then
    return null;
  end if;

  select c.id into v_card_id
  from public.cards c
  where c.owner_id=p_user
    and c.category='Fusion'
    and c.discovery_identity=v_identity
    and c.copies<99
    and not coalesce(c.is_golden,false)
    and not coalesce(c.is_monochrome,false)
    and c.standalone_variant_id is null
    and not exists(
      select 1 from public.bf_card_grades grade
      where grade.card_id=c.id and grade.owner_id=c.owner_id
    )
  order by c.created_at,c.id
  limit 1
  for update;

  if found then
    update public.cards
    set copies=copies+1
    where id=v_card_id
    returning id into v_card_id;
    return v_card_id;
  end if;

  v_previous_grant:=coalesce(current_setting('bf.rank_reward_grant',true),'');
  perform set_config('bf.rank_reward_grant',p_user::text,true);
  insert into public.cards(
    owner_id,name,element,secondary_element,tertiary_element,power,category,rarity,
    species,art_seed,description,recipe,discovery_identity,shared_name,shared_image_path,
    copies,fusion_duplicate_confirmed
  ) values(
    p_user,v_name,v_element,v_secondary_element,v_tertiary_element,v_power,'Fusion',v_rarity,
    v_species,v_art_seed,'Found in a Complex Roguelite Fusion Pack.',
    jsonb_build_object('parents','[]'::jsonb,'ingredients',coalesce(v_recipe->'ingredients','[]'::jsonb)),
    v_identity,v_name,v_image_path,1,true
  ) returning id into v_card_id;
  perform set_config('bf.rank_reward_grant',v_previous_grant,true);

  return v_card_id;
end
$function$;

revoke all on function public.bf_roguelite_grant_shared_fusion(uuid,text) from public,anon,authenticated;

do $patch$
declare
  v_definition text;
  v_pack_start text:=$start$elsif item->>'kind'='pack' then$start$;
  v_pack_end text:=$end$elsif item->>'kind'='upgrade' then$end$;
  v_pack_branch text:=$branch$elsif item->>'kind'='pack' then
      element_filter:=case item_id when 'air_pack' then 'Air' when 'earth_pack' then 'Earth' when 'water_pack' then 'Water' else null end;
      for counter in 1..3 loop
        if item_id='fusion_pack' then
          draw_rarity:=case when random()<0.05 then 'mythical' when random()<0.105263 then 'legendary' else null end;
          granted_id:=public.bf_roguelite_grant_shared_fusion(uid,draw_rarity);
          if granted_id is null and draw_rarity is not null then
            granted_id:=public.bf_roguelite_grant_shared_fusion(uid,null);
          end if;
          if granted_id is null then raise exception 'No eligible shared Fusion cards are available for this pack.'; end if;
          update public.bf_complex_roguelite_runs
          set obtained_card_ids=array_append(obtained_card_ids,granted_id)
          where id=r.id;
        else
          if item_id='mythic_pack' and counter=1 then draw_rarity:='mythical';
          else
            draw_rarity:=case when random()<0.05 then 'mythical' when random()<0.105263 then 'legendary' else null end;
          end if;
          select a.id into catalog_id from public.bf_active_animal_catalog a
            join public.bf_animal_catalog catalog on catalog.id=a.id
            join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
            join storage.objects roguelite_art
              on roguelite_art.bucket_id='catalog-art' and roguelite_art.name=sd.image_path
            where catalog.complex_ability_id is not null and (element_filter is null or a.element=element_filter)
              and (draw_rarity is null or a.rarity=draw_rarity)
              and not coalesce(sd.exclusive,false)
            order by gen_random_uuid() limit 1;
          if catalog_id is null then
            if item_id='mythic_pack' and counter=1 then
              raise exception 'No eligible Mythical cards are available for this pack right now.';
            end if;
            select a.id into catalog_id from public.bf_active_animal_catalog a
              join public.bf_animal_catalog catalog on catalog.id=a.id
              join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
              join storage.objects roguelite_art
                on roguelite_art.bucket_id='catalog-art' and roguelite_art.name=sd.image_path
              where catalog.complex_ability_id is not null and (element_filter is null or a.element=element_filter)
                and not coalesce(sd.exclusive,false)
              order by gen_random_uuid() limit 1;
          end if;
          if catalog_id is null then raise exception 'No eligible cards are available for that pack.'; end if;
          granted_id:=public.bf_roguelite_grant_card(uid,catalog_id);
          update public.bf_complex_roguelite_runs
          set obtained_card_ids=array_append(obtained_card_ids,granted_id)
          where id=r.id;
        end if;
        catalog_id:=null;
        granted_id:=null;
      end loop;
      update public.bf_complex_roguelite_runs set shop=(select jsonb_agg(
        case when value->>'id'=item_id then
          jsonb_set(jsonb_set(value,'{purchased}','true'::jsonb),'{ticket_discount}','false'::jsonb)
        when (value->>'ticket_discount')::boolean is true then
          jsonb_set(jsonb_set(value,'{cost}',value->'base_cost'),'{ticket_discount}','false'::jsonb)
        else value end)
        from jsonb_array_elements(shop) value),updated_at=clock_timestamp() where id=r.id;

    $branch$;
  v_start integer;
  v_end_relative integer;
  v_count integer;
  v_old text;
  v_new text;
begin
  select pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure)
  into v_definition;
  if v_definition is null then raise exception 'Roguelite action function is missing.'; end if;

  v_start:=strpos(v_definition,v_pack_start);
  if v_start=0 then raise exception 'Roguelite pack-purchase block could not be located.'; end if;
  v_end_relative:=strpos(substring(v_definition from v_start),v_pack_end);
  if v_end_relative=0 then raise exception 'Roguelite pack-purchase block has no safe end marker.'; end if;
  v_definition:=substring(v_definition from 1 for v_start-1)
    ||v_pack_branch
    ||substring(v_definition from v_start+v_end_relative-1);

  v_old:=$old$('air_pack','earth_pack','water_pack','wild_pack','mythic_pack')$old$;
  v_new:=$new$('air_pack','earth_pack','water_pack','wild_pack','mythic_pack','fusion_pack')$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'The Discount Ticket pack list was not found exactly once.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$select deck.card_id,coalesce(r.card_modifiers->deck.card_id::text->>'ability_id',catalog.complex_ability_id)
          into card_uuid,current_ability
        from unnest(r.deck_card_ids) deck(card_id)
        join public.cards c on c.id=deck.card_id and c.owner_id=uid
        join public.bf_animal_catalog catalog on catalog.id=c.source_catalog_id$old$;
  v_new:=$new$select deck.card_id,coalesce(r.card_modifiers->deck.card_id::text->>'ability_id',c.complex_ability_id,catalog.complex_ability_id)
          into card_uuid,current_ability
        from unnest(r.deck_card_ids) deck(card_id)
        join public.cards c on c.id=deck.card_id and c.owner_id=uid
        left join public.bf_animal_catalog catalog on catalog.id=c.source_catalog_id$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'The Ability Crystal card lookup was not found exactly once.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$select coalesce(modifier->>'ability_id',catalog.complex_ability_id)
          into current_ability from public.cards c
          join public.bf_animal_catalog catalog on catalog.id=c.source_catalog_id
          where c.id=card_uuid and c.owner_id=uid$old$;
  v_new:=$new$select coalesce(modifier->>'ability_id',c.complex_ability_id,catalog.complex_ability_id)
          into current_ability from public.cards c
          left join public.bf_animal_catalog catalog on catalog.id=c.source_catalog_id
          where c.id=card_uuid and c.owner_id=uid$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'The card ability-upgrade lookup was not found exactly once.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  execute v_definition;
end
$patch$;

do $patch_card_json$
declare
  v_definition text;
  v_old text:=$old$'complex_ability_id',coalesce(p_modifier->>'ability_id',$old$;
  v_new text:=$new$'complex_ability_id',coalesce(p_modifier->>'ability_id',p_card.complex_ability_id,$new$;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_card_json(public.cards,jsonb,integer)'::regprocedure)
  into v_definition;
  if v_definition is null then raise exception 'Roguelite card serializer is missing.'; end if;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count=1 then
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  elsif v_count=0 and strpos(v_definition,'p_card.complex_ability_id')>0 then
    null;
  else
    raise exception 'The Roguelite card ability serializer changed unexpectedly.';
  end if;
end
$patch_card_json$;

do $verify$
declare
  v_action text;
  v_card_json text;
  v_shop jsonb;
  v_run uuid;
begin
  select pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure) into v_action;
  select pg_get_functiondef('public.bf_roguelite_card_json(public.cards,jsonb,integer)'::regprocedure) into v_card_json;
  if strpos(v_action,'bf_roguelite_grant_shared_fusion')=0
    or strpos(v_action,'''fusion_pack''')=0
    or strpos(v_action,'offer->>''id'' in (''air_pack'',''earth_pack'',''water_pack'',''wild_pack'',''mythic_pack'',''fusion_pack'')')=0
    or strpos(v_card_json,'p_card.complex_ability_id')=0 then
    raise exception 'Fusion Pack purchase, discounts, or Complex ability support did not install.';
  end if;
  select id into v_run from public.bf_complex_roguelite_runs order by created_at desc limit 1;
  if v_run is not null then
    v_shop:=public.bf_roguelite_refresh_shop(v_run);
    if (select count(*) from jsonb_array_elements(v_shop) offer where offer->>'kind'='pack')<>3 then
      raise exception 'A Roguelite shop refresh must return exactly three card packs.';
    end if;
  end if;
end
$verify$;

notify pgrst,'reload schema';
commit;
