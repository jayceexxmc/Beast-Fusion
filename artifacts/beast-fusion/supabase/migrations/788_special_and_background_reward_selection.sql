begin;
-- Checked edits of the CURRENT canonical definitions preserve the settlement
-- wrappers and their receipts. Direct legacy RPCs remain compatible while old
-- deployments finish draining; the trusted API enables the cache branch.
create or replace function public.bf_install_cached_selection(
 p_function regprocedure,p_anchor text,p_branch text
) returns void language plpgsql as $$
declare definition text:=pg_get_functiondef(p_function);first_pos integer;last_pos integer;original text;
begin
 p_branch:=replace(p_branch,
  'if not found then perform public.bf_catalog_oracle_missing(choice);end if;',
  'if not found and choice is not null then perform public.bf_catalog_oracle_missing(choice);end if;');
 if position(p_branch in definition)>0 then return;end if;
 first_pos:=position(p_anchor in definition);
 if first_pos=0 then raise exception 'Unexpected reward definition: %',p_function;end if;
 last_pos:=first_pos+position(';' in substring(definition from first_pos))-1;
 if last_pos<first_pos then raise exception 'Unterminated reward selector: %',p_function;end if;
 original:=substring(definition from first_pos for last_pos-first_pos+1);
 execute overlay(definition placing
   'if current_setting(''bf.catalog_oracle_enabled'',true)=''true'' then '||p_branch||
   ' else '||original||' end if;'
   from first_pos for last_pos-first_pos+1);
end $$;
revoke all on function public.bf_install_cached_selection(regprocedure,text,text) from public,anon,authenticated;

-- Global pack configuration is also derived in Node; otherwise a background
-- queue scan would continue enumerating the catalog before drawing anything.
do $$
declare definition text:=pg_get_functiondef('public.bf_crate_config(text)'::regprocedure);
 branch text:=$b$
  if current_setting('bf.catalog_oracle_enabled',true)='true' then
   return public.bf_catalog_oracle_choice('offer',auth.uid(),jsonb_build_object('key',p_key,
    'ranked',coalesce(current_setting('bf.rank_crate_open',true),'')=auth.uid()::text));
  end if;
$b$;
begin
 if position(branch in definition)=0 then
  if position('return public.bf_crate_config_before_memory(p_key);' in definition)=0 then
   raise exception 'Unexpected pack configuration wrapper';
  end if;
  execute replace(definition,'return public.bf_crate_config_before_memory(p_key);',
    branch||'return public.bf_crate_config_before_memory(p_key);');
 end if;
end $$;

do $$
declare definition text:=pg_get_functiondef('public.bf_grant_crate_cards(uuid,text)'::regprocedure);
 branch text:=$b$elsif current_setting('bf.catalog_oracle_enabled',true)='true' then
   select * into pick from public.bf_catalog_oracle_pack_pick(p_user,p_key,is_duplicate,use_rarity_chances,fusion_only);
  elsif fusion_only then$b$;
begin
 if position(branch in definition)=0 then
  if position('elsif fusion_only then' in definition)=0 then raise exception 'Unexpected pack draw definition';end if;
  execute replace(definition,'elsif fusion_only then',branch);
 end if;
end $$;

select public.bf_install_cached_selection('public.bf_crate_variant_drop()',
 'select cv.* into v',$b$
 declare choice jsonb;begin
  choice:=public.bf_catalog_oracle_choice('crate_variant',new.user_id,'{"seed_order":true}');
  select cv.* into v from public.bf_card_variants cv where cv.id=(choice->>'id')::uuid
   and cv.active and not cv.exclusive and not cv.ranked_prize and cv.raid_event_id is null
   and cv.room_raid_template_id is null and not public.bf_catalog_retired(cv.parent_identity)
   and(not(select art_only from public.bf_catalog_presentation) or cv.image_path is not null)
   for update;
  if not found then perform public.bf_catalog_oracle_missing(choice);end if;
 end;
$b$);

select public.bf_install_cached_selection('public.bf_crate_bonus_item_drops()',
 'select * into cosmetic
    from public.bf_cosmetic_catalog',$b$
 declare choice jsonb;begin
  choice:=public.bf_catalog_oracle_choice('crate_cosmetic',new.user_id,'{"seed_order":true}');
  select * into cosmetic from public.bf_cosmetic_catalog c
   where c.kind=choice->>'kind' and c.key=choice->>'key'
    and not c.exclusive and c.key not in('outline-black','outline-white');
  if not found then perform public.bf_catalog_oracle_missing(choice);end if;
 end;
$b$);
select public.bf_install_cached_selection('public.bf_crate_bonus_item_drops()',
 'select * into cosmetic
  from public.bf_cosmetic_catalog',$b$
 declare choice jsonb;begin
  choice:=public.bf_catalog_oracle_choice('global_cosmetic',new.user_id,'{}');
  select * into cosmetic from public.bf_cosmetic_catalog c
   where c.kind=choice->>'kind' and c.key=choice->>'key'
    and not c.exclusive and c.key not in('outline-black','outline-white');
  if not found then perform public.bf_catalog_oracle_missing(choice);end if;
 end;
$b$);

select public.bf_install_cached_selection('public.bf_ranked_variant(uuid,boolean)',
 'select cv.* into v',$b$
 declare choice jsonb;begin
  choice:=public.bf_catalog_oracle_choice('ranked_variant',p_user,jsonb_build_object('animated',p_animated));
  select cv.* into v from public.bf_card_variants cv where cv.id=(choice->>'id')::uuid
   and cv.active and not public.bf_catalog_retired(cv.parent_identity) and not cv.ranked_prize
   and cv.raid_event_id is null and cv.room_raid_template_id is null and cv.discovered_at is null
   and(cv.parent_identity like 'animal:%' or exists(select 1 from public.cards base where base.discovery_identity=cv.parent_identity))
   and(not(select art_only from public.bf_catalog_presentation) or cv.image_path is not null)
   and p_animated=(lower(coalesce(cv.label,'')) ~ '(^|[^[:alpha:]])animated([^[:alpha:]]|$)' or right(lower(coalesce(cv.image_path,'')),4)='.gif')
   for update skip locked;
  if not found then perform public.bf_catalog_oracle_missing(choice);end if;
 end;
$b$);

select public.bf_install_cached_selection('public.bf_care_level_reward_roll(uuid)',
 'select crate.key into crate_key',$b$
 declare choice jsonb;begin
  choice:=public.bf_catalog_oracle_choice('care_pack',p_user,'{}');
  select c.key into crate_key from public.bf_crate_types c where c.key=choice->>'key' and c.enabled;
  if not found then perform public.bf_catalog_oracle_missing(choice);end if;
 end;
$b$);
select public.bf_install_cached_selection('public.bf_care_level_reward_roll(uuid)',
 'select animal.id into animal_id',$b$
 declare choice jsonb;begin
  choice:=public.bf_catalog_oracle_choice('illustrated',p_user,'{}');
  select a.id into animal_id from public.bf_animal_catalog a where a.id=(choice->>'id')::uuid
   and public.bf_catalog_oracle_animal_valid(p_user,a.id,null);
  if not found then perform public.bf_catalog_oracle_missing(choice);end if;
 end;
$b$);
select public.bf_install_cached_selection('public.bf_care_level_loot_before_preloads(uuid,uuid)',
 'select x.key into key',$b$
 declare choice jsonb;begin
  choice:=public.bf_catalog_oracle_choice('care_pack',p_user,'{}');
  select c.key into key from public.bf_crate_types c where c.key=choice->>'key' and c.enabled;
  if not found then perform public.bf_catalog_oracle_missing(choice);end if;
 end;
$b$);
select public.bf_install_cached_selection('public.bf_care_level_loot_before_preloads(uuid,uuid)',
 'select * into t from public.bf_illustrated_reward_pool',$b$
 declare choice jsonb;begin
  choice:=public.bf_catalog_oracle_choice('illustrated',p_user,'{}');
  select catalog.* into t from public.bf_animal_catalog catalog where catalog.id=(choice->>'id')::uuid
   and public.bf_catalog_oracle_animal_valid(p_user,catalog.id,null);
  if not found then perform public.bf_catalog_oracle_missing(choice);end if;
 end;
$b$);
select public.bf_install_cached_selection('public.bf_care_level_loot(uuid,uuid)',
 'select * into animal
      from public.bf_illustrated_reward_pool',$b$
 select catalog.* into animal from public.bf_animal_catalog catalog
  where catalog.id=(prepared->>'catalog_id')::uuid
   and public.bf_catalog_oracle_animal_valid(p_user,catalog.id,null);
$b$);

select public.bf_install_cached_selection('public.bf_level_rewards_collect(boolean)',
 'select coalesce(array_agg(tier)',$b$
 available_tiers:=array(select jsonb_array_elements_text(public.bf_catalog_oracle_choice('available_tiers',uid,'{}')->'tiers'));
$b$);
select public.bf_install_cached_selection('public.bf_level_rewards_collect(boolean)',
 'select a.*,not exists',$b$
 declare choice jsonb;begin
  choice:=public.bf_catalog_oracle_choice('level_card',uid,jsonb_build_object('rarity',r.rarity));
  select catalog.*,not exists(select 1 from public.cards where owner_id=uid and source_catalog_id=catalog.id) is_unowned
   into t from public.bf_animal_catalog catalog where catalog.id=(choice->>'id')::uuid
    and public.bf_catalog_oracle_animal_valid(uid,catalog.id,r.rarity);
  if not found then perform public.bf_catalog_oracle_missing(choice);end if;
 end;
$b$);
select public.bf_install_cached_selection('public.bf_minigame_win_card_deliver(uuid,text,uuid)',
 'select v.* into variant',$b$
 declare choice jsonb;begin
  choice:=public.bf_catalog_oracle_choice('milestone_variant',p_user,'{}');
  select v.* into variant from public.bf_card_variants v where v.id=(choice->>'id')::uuid and v.active
   and not v.ranked_prize and v.raid_event_id is null and v.room_raid_template_id is null
   and not public.bf_catalog_retired(v.parent_identity)
   and(not(select art_only from public.bf_catalog_presentation) or v.image_path is not null)
   and public.bf_variant_parent(v.parent_identity) is not null
   and(v.parent_identity like 'animal:%' or exists(select 1 from public.cards base where base.discovery_identity=v.parent_identity))
   for update skip locked;
  if not found then perform public.bf_catalog_oracle_missing(choice);end if;
 end;
$b$);
select public.bf_install_cached_selection('public.bf_minigame_win_card_deliver(uuid,text,uuid)',
 'select * into animal from public.bf_completion_animal_pool',$b$
 declare choice jsonb;begin
  choice:=public.bf_catalog_oracle_choice('level_card',p_user,jsonb_build_object('rarity',milestone.reward_type,'prefer_new',false,'illustrated',true));
  select catalog.* into animal from public.bf_animal_catalog catalog where catalog.id=(choice->>'id')::uuid
   and catalog.rarity=milestone.reward_type and public.bf_catalog_oracle_animal_valid(p_user,catalog.id,null);
  if not found then perform public.bf_catalog_oracle_missing(choice);end if;
 end;
$b$);
drop function public.bf_install_cached_selection(regprocedure,text,text);
notify pgrst,'reload schema';
commit;
