begin;
set local lock_timeout='5s';

-- Keep the live raid-save wrappers and idempotency checks intact while
-- accepting a validated regular Complex Mode ability for standalone cards.
do $room$
declare
  definition text:=pg_get_functiondef('public.bf_admin_room_raid_save(jsonb)'::regprocedure);
  anchor text;
begin
  if position('raid_standalone_ability_v1' in definition)>0 then return;end if;
  anchor:=$anchor$stats_payload:=jsonb_build_object('name',label_value,'element',stats_payload->>'element',$anchor$;
  if position(anchor in definition)=0 then raise exception 'Room Raid stats snapshot changed; review standalone ability support';end if;
  definition:=replace(definition,anchor,$replacement$-- raid_standalone_ability_v1
    if nullif(stats_payload->>'complex_ability_id','') is not null and not exists(
      select 1 from public.bf_complex_ability_catalog ability
      where ability.id=nullif(stats_payload->>'complex_ability_id','') and not ability.fakimal_only
    ) then raise exception 'Choose a valid regular Complex Mode ability';end if;
    stats_payload:=jsonb_build_object('name',label_value,'element',stats_payload->>'element',$replacement$);
  anchor:=$anchor$'category','Fusion','recipe','[]'::jsonb$anchor$;
  if position(anchor in definition)=0 then raise exception 'Room Raid standalone stats fields changed';end if;
  definition:=replace(definition,anchor,$replacement$'complex_ability_id',nullif(stats_payload->>'complex_ability_id',''),'category','Fusion','recipe','[]'::jsonb$replacement$);
  execute definition;
end
$room$;

do $weekly$
declare
  definition text:=pg_get_functiondef('public.bf_admin_raid_save(jsonb)'::regprocedure);
  anchor text;
begin
  if position('raid_standalone_ability_v1' in definition)>0 then return;end if;
  anchor:=$anchor$stats_payload:=jsonb_build_object($anchor$;
  if position(anchor in definition)=0 then raise exception 'Weekly Boss Raid stats snapshot changed; review standalone ability support';end if;
  definition:=replace(definition,anchor,$replacement$-- raid_standalone_ability_v1
     if nullif(stats_payload->>'complex_ability_id','') is not null and not exists(
       select 1 from public.bf_complex_ability_catalog ability
       where ability.id=nullif(stats_payload->>'complex_ability_id','') and not ability.fakimal_only
     ) then raise exception 'Choose a valid regular Complex Mode ability';end if;
     stats_payload:=jsonb_build_object($replacement$);
  anchor:=$anchor$'category','Animal','recipe','[]'::jsonb$anchor$;
  if position(anchor in definition)=0 then raise exception 'Weekly Boss Raid standalone stats fields changed';end if;
  definition:=replace(definition,anchor,$replacement$'complex_ability_id',nullif(stats_payload->>'complex_ability_id',''),'category','Animal','recipe','[]'::jsonb$replacement$);
  execute definition;
end
$weekly$;

create or replace function public.bf_variant_make_card(p_user uuid,p_variant uuid,p_suppress_xp boolean default false)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $function$
declare v public.bf_card_variants; stats jsonb; card_name text;
  old_grant text:=coalesce(current_setting('bf.rank_reward_grant',true),'');
  old_suppress text:=coalesce(current_setting('bf.card_xp_suppressed',true),'');
  old_ability_write text:=coalesce(current_setting('bf.custom_card_ability_write',true),'');
begin
  select * into v from public.bf_card_variants where id=p_variant;
  if v.id is null then raise exception 'Variant unavailable';end if;
  stats:=public.bf_variant_effective_stats(v.id);
  if not public.bf_variant_stats_valid(stats) then
    raise exception 'Variant stats are unavailable; an administrator must assign valid card stats';
  end if;
  if nullif(stats->>'complex_ability_id','') is not null and not exists(
    select 1 from public.bf_complex_ability_catalog ability
    where ability.id=nullif(stats->>'complex_ability_id','') and not ability.fakimal_only
  ) then raise exception 'Variant has an invalid Complex Mode ability';end if;
  card_name:=case when v.parent_identity is null then v.label
    else coalesce(public.bf_variant_parent(v.parent_identity),'Creature')||' · '||v.label end;
  card_name:=left(card_name,40);
  perform set_config('bf.rank_reward_grant',p_user::text,true);
  if p_suppress_xp then perform set_config('bf.card_xp_suppressed','true',true);end if;
  perform set_config('bf.custom_card_ability_write','on',true);
  insert into public.cards(
    owner_id,name,element,secondary_element,tertiary_element,power,category,rarity,complex_ability_id,
    recipe,source_catalog_id,discovery_identity,shared_name,shared_image_path,
    image_path,species,art_seed,standalone_variant_id,copies
  ) values(
    p_user,card_name,stats->>'element',stats->>'secondary_element',stats->>'tertiary_element',
    (stats->>'power')::integer,'Animal',stats->>'rarity',
    coalesce(nullif(stats->>'complex_ability_id',''),public.bf_complex_animal_ability(card_name,v.label,null)),
    null,null,'variant:'||v.id::text,card_name,v.image_path,null,v.label,
    (hashtext(v.id::text) & 2147483647),v.id,1
  )
  on conflict(owner_id,standalone_variant_id) where standalone_variant_id is not null do nothing;
  perform set_config('bf.rank_reward_grant',old_grant,true);
  perform set_config('bf.card_xp_suppressed',old_suppress,true);
  perform set_config('bf.custom_card_ability_write',old_ability_write,true);
exception when others then
  perform set_config('bf.rank_reward_grant',old_grant,true);
  perform set_config('bf.card_xp_suppressed',old_suppress,true);
  perform set_config('bf.custom_card_ability_write',old_ability_write,true);
  raise;
end
$function$;

create or replace function public.bf_variant_sync_card_rows(p_variant uuid)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $function$
declare v public.bf_card_variants; stats jsonb; c record; card_name text;
  old_grant text:=coalesce(current_setting('bf.rank_reward_grant',true),'');
  old_ability_write text:=coalesce(current_setting('bf.custom_card_ability_write',true),'');
  old_ability_migration text:=coalesce(current_setting('bf.complex_ability_migration',true),'');
begin
  select * into v from public.bf_card_variants where id=p_variant;
  if v.id is null then return;end if;
  stats:=public.bf_variant_effective_stats(v.id);
  if not public.bf_variant_stats_valid(stats) then
    raise exception 'Variant stats must include a valid element, rarity and power from 0 to 10';
  end if;
  if nullif(stats->>'complex_ability_id','') is not null and not exists(
    select 1 from public.bf_complex_ability_catalog ability
    where ability.id=nullif(stats->>'complex_ability_id','') and not ability.fakimal_only
  ) then raise exception 'Variant has an invalid Complex Mode ability';end if;
  card_name:=case when v.parent_identity is null then v.label
    else coalesce(public.bf_variant_parent(v.parent_identity),'Creature')||' · '||v.label end;
  card_name:=left(card_name,40);
  perform set_config('bf.custom_card_ability_write','on',true);
  perform set_config('bf.complex_ability_migration','on',true);
  for c in select id,owner_id from public.cards where standalone_variant_id=v.id for update loop
    perform set_config('bf.rank_reward_grant',c.owner_id::text,true);
    update public.cards set name=card_name,shared_name=card_name,
      element=stats->>'element',secondary_element=stats->>'secondary_element',
      tertiary_element=stats->>'tertiary_element',power=(stats->>'power')::integer,
      rarity=stats->>'rarity',
      complex_ability_id=coalesce(nullif(stats->>'complex_ability_id',''),public.bf_complex_animal_ability(card_name,v.label,null)),
      shared_image_path=v.image_path,image_path=null,
      species=v.label,discovery_identity='variant:'||v.id::text
      where id=c.id;
  end loop;
  perform set_config('bf.rank_reward_grant',old_grant,true);
  perform set_config('bf.custom_card_ability_write',old_ability_write,true);
  perform set_config('bf.complex_ability_migration',old_ability_migration,true);
exception when others then
  perform set_config('bf.rank_reward_grant',old_grant,true);
  perform set_config('bf.custom_card_ability_write',old_ability_write,true);
  perform set_config('bf.complex_ability_migration',old_ability_migration,true);
  raise;
end
$function$;

notify pgrst,'reload schema';
commit;
