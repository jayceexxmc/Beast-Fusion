begin;

alter table public.bf_daily_spinner_claims
 drop constraint if exists bf_daily_spinner_claims_reward_category_check;
alter table public.bf_daily_spinner_claims
 add constraint bf_daily_spinner_claims_reward_category_check
 check (reward_category in (
  'common','uncommon','rare','epic','legendary','mythic','variant','cosmetic',
  'coins_1000','coins_5000','coins_10000'
 ));

alter table public.bf_cosmetic_items
 add column if not exists source_daily_spinner uuid;
alter table public.bf_cosmetic_items
 drop constraint if exists bf_cosmetic_items_source_check;
alter table public.bf_cosmetic_items
 add constraint bf_cosmetic_items_source_check
 check (num_nonnulls(
  source_exploration,source_adjustment,source_inbox,source_crate_opening,source_daily_spinner
 )=1);

do $source_fk$
begin
 if not exists (
  select 1 from pg_constraint
  where conrelid='public.bf_cosmetic_items'::regclass
   and conname='bf_cosmetic_items_source_daily_spinner_fkey'
 ) then
  alter table public.bf_cosmetic_items
   add constraint bf_cosmetic_items_source_daily_spinner_fkey
   foreign key (user_id,source_daily_spinner)
   references public.bf_daily_spinner_claims(user_id,request_id)
   deferrable initially deferred;
 end if;
end
$source_fk$;

create unique index if not exists bf_cosmetic_items_daily_spinner_once
 on public.bf_cosmetic_items(user_id,source_daily_spinner)
 where source_daily_spinner is not null;

create or replace function public.bf_daily_spinner_reward_category(p_roll integer)
returns text
language plpgsql
immutable
strict
set search_path=public,pg_temp
as $function$
begin
 if p_roll<0 or p_roll>=10000 then
  raise exception 'Daily Spinner roll must be between 0 and 9999';
 end if;
 return case
  when p_roll<625 then 'common'
  when p_roll<1250 then 'uncommon'
  when p_roll<2500 then 'rare'
  when p_roll<3750 then 'epic'
  when p_roll<5000 then 'legendary'
  when p_roll<6250 then 'mythic'
  when p_roll<7500 then 'variant'
  when p_roll<8750 then 'cosmetic'
  when p_roll<9600 then 'coins_5000'
  else 'coins_10000'
 end;
end
$function$;
revoke all on function public.bf_daily_spinner_reward_category(integer) from public,anon,authenticated;

do $state_patch$
declare
 definition text:=pg_get_functiondef('public.bf_daily_spinner_state()'::regprocedure);
 updated text;
 old_text text;
 new_text text;
begin
 if position('cosmetic_pool_count' in definition)=0 then
  updated:=replace(definition,
   ' common_count integer:=0;'||chr(10)||' rare_count integer:=0;',
   ' common_count integer:=0;'||chr(10)||' uncommon_count integer:=0;'||chr(10)||' rare_count integer:=0;');
  if updated=definition then raise exception 'Could not add the Uncommon spinner pool count'; end if;
  definition:=updated;

  updated:=replace(definition,
   ' mythic_count integer:=0;'||chr(10)||' missing text[];',
   ' mythic_count integer:=0;'||chr(10)||' cosmetic_count integer:=0;'||chr(10)||' missing text[];');
  if updated=definition then raise exception 'Could not add the cosmetic spinner pool count'; end if;
  definition:=updated;

  old_text:=$old$count(*) filter(where a.rarity='common'),
  count(*) filter(where a.rarity='rare'),$old$;
  new_text:=$new$count(*) filter(where a.rarity='common'),
  count(*) filter(where a.rarity='uncommon'),
  count(*) filter(where a.rarity='rare'),$new$;
  updated:=replace(definition,old_text,new_text);
  if updated=definition then raise exception 'Could not add the Uncommon spinner query'; end if;
  definition:=updated;

  updated:=replace(definition,
   'into common_count,rare_count,epic_count,legendary_count,mythic_count',
   'into common_count,uncommon_count,rare_count,epic_count,legendary_count,mythic_count');
  if updated=definition then raise exception 'Could not add the Uncommon spinner count target'; end if;
  definition:=updated;

  old_text:='from public.bf_completion_animal_pool(uid) a;';
  new_text:='from public.bf_completion_animal_pool(uid) a;'||chr(10)||
   ' select count(*) into cosmetic_count'||chr(10)||
   ' from public.bf_cosmetic_catalog c'||chr(10)||
   ' where not c.exclusive and c.key not in (''outline-black'',''outline-white'');';
  updated:=replace(definition,old_text,new_text);
  if updated=definition then raise exception 'Could not add the eligible cosmetic pool check'; end if;
  definition:=updated;

  old_text:=$old$(1,'Common',common_count),(2,'Rare',rare_count),(3,'Epic',epic_count),
  (4,'Legendary',legendary_count),(5,'Mythic',mythic_count)$old$;
  new_text:=$new$(1,'Common',common_count),(2,'Uncommon',uncommon_count),(3,'Rare',rare_count),
  (4,'Epic',epic_count),(5,'Legendary',legendary_count),(6,'Mythic',mythic_count),
  (7,'Cosmetic',cosmetic_count)$new$;
  updated:=replace(definition,old_text,new_text);
  if updated=definition then raise exception 'Could not add Uncommon and Cosmetic eligibility checks'; end if;
  definition:=updated;

  updated:=replace(definition,
   '''common'',common_count,''rare'',rare_count,''epic'',epic_count,',
   '''common'',common_count,''uncommon'',uncommon_count,''rare'',rare_count,''epic'',epic_count,');
  if updated=definition then raise exception 'Could not expose the Uncommon spinner pool count'; end if;
  definition:=updated;

  updated:=replace(definition,
   '''unavailable_reason'',case when coalesce(cardinality(missing),0)>0 then',
   '''cosmetic_pool_count'',cosmetic_count,'||chr(10)||
   '  ''unavailable_reason'',case when coalesce(cardinality(missing),0)>0 then');
  if updated=definition then raise exception 'Could not expose cosmetic pool availability'; end if;
  definition:=updated;

  updated:=replace(definition,'these card pools have no eligible rewards:','these reward pools have no eligible rewards:');
  if updated=definition then raise exception 'Could not update the spinner availability message'; end if;
  definition:=updated;
  execute definition;
 elsif position('uncommon_count' in definition)=0 then
  raise exception 'Daily Spinner state has an unexpected partial update';
 end if;
end
$state_patch$;

do $claim_patch$
declare
 definition text:=pg_get_functiondef('public.bf_daily_spinner_claim(uuid)'::regprocedure);
 updated text;
 old_text text;
 new_text text;
begin
 if position('bf_daily_spinner_reward_category(roll)' in definition)=0 then
  updated:=replace(definition,
   ' common_count integer:=0;'||chr(10)||' rare_count integer:=0;',
   ' common_count integer:=0;'||chr(10)||' uncommon_count integer:=0;'||chr(10)||' rare_count integer:=0;');
  if updated=definition then raise exception 'Could not add the Uncommon claim pool count'; end if;
  definition:=updated;

  updated:=replace(definition,
   ' mythic_count integer:=0;'||chr(10)||' missing text[];',
   ' mythic_count integer:=0;'||chr(10)||' cosmetic_count integer:=0;'||chr(10)||' missing text[];');
  if updated=definition then raise exception 'Could not add the cosmetic claim pool count'; end if;
  definition:=updated;

  updated:=replace(definition,
   ' variant public.bf_card_variants;'||chr(10)||' card_json jsonb;',
   ' variant public.bf_card_variants;'||chr(10)||
   ' cosmetic_item public.bf_cosmetic_catalog;'||chr(10)||
   ' card_json jsonb;');
  if updated=definition then raise exception 'Could not declare the cosmetic reward record'; end if;
  definition:=updated;

  old_text:=$old$count(*) filter(where a.rarity='common'),
  count(*) filter(where a.rarity='rare'),$old$;
  new_text:=$new$count(*) filter(where a.rarity='common'),
  count(*) filter(where a.rarity='uncommon'),
  count(*) filter(where a.rarity='rare'),$new$;
  updated:=replace(definition,old_text,new_text);
  if updated=definition then raise exception 'Could not add the Uncommon claim query'; end if;
  definition:=updated;

  updated:=replace(definition,
   'into common_count,rare_count,epic_count,legendary_count,mythic_count',
   'into common_count,uncommon_count,rare_count,epic_count,legendary_count,mythic_count');
  if updated=definition then raise exception 'Could not add the Uncommon claim count target'; end if;
  definition:=updated;

  old_text:='from public.bf_completion_animal_pool(uid) a;';
  new_text:='from public.bf_completion_animal_pool(uid) a;'||chr(10)||
   ' select count(*) into cosmetic_count'||chr(10)||
   ' from public.bf_cosmetic_catalog c'||chr(10)||
   ' where not c.exclusive and c.key not in (''outline-black'',''outline-white'');';
  updated:=replace(definition,old_text,new_text);
  if updated=definition then raise exception 'Could not add the eligible cosmetic claim check'; end if;
  definition:=updated;

  old_text:=$old$(1,'Common',common_count),(2,'Rare',rare_count),(3,'Epic',epic_count),
  (4,'Legendary',legendary_count),(5,'Mythic',mythic_count)$old$;
  new_text:=$new$(1,'Common',common_count),(2,'Uncommon',uncommon_count),(3,'Rare',rare_count),
  (4,'Epic',epic_count),(5,'Legendary',legendary_count),(6,'Mythic',mythic_count),
  (7,'Cosmetic',cosmetic_count)$new$;
  updated:=replace(definition,old_text,new_text);
  if updated=definition then raise exception 'Could not add Uncommon and Cosmetic claim checks'; end if;
  definition:=updated;

  updated:=replace(definition,
   'these card pools have no eligible rewards:',
   'these reward pools have no eligible rewards:');
  if updated=definition then raise exception 'Could not update the spinner claim error'; end if;
  definition:=updated;

  old_text:=$old$roll:=public.bf_random_int(1000);
 category:=case
  when roll<125 then 'common'
  when roll<250 then 'rare'
  when roll<375 then 'epic'
  when roll<500 then 'legendary'
  when roll<625 then 'mythic'
  when roll<750 then 'variant'
  when roll<875 then 'coins_1000'
  when roll<960 then 'coins_5000'
  else 'coins_10000'
 end;$old$;
  new_text:=$new$roll:=public.bf_random_int(10000);
 category:=public.bf_daily_spinner_reward_category(roll);$new$;
  updated:=replace(definition,old_text,new_text);
  if updated=definition then raise exception 'Could not replace Daily Spinner odds'; end if;
  definition:=updated;

  updated:=replace(definition,
   'if category in (''common'',''rare'',''epic'',''legendary'',''mythic'') then',
   'if category in (''common'',''uncommon'',''rare'',''epic'',''legendary'',''mythic'') then');
  if updated=definition then raise exception 'Could not add the Uncommon card branch'; end if;
  definition:=updated;

  old_text:=$old$ else
   coin_amount:=case category$old$;
  new_text:=$new$ elsif category='cosmetic' then
   select * into cosmetic_item
   from public.bf_cosmetic_catalog c
   where not c.exclusive and c.key not in ('outline-black','outline-white')
   order by gen_random_uuid()
   limit 1;
   if not found then raise exception 'No eligible non-exclusive cosmetics remain; no spin was recorded'; end if;

   insert into public.bf_cosmetic_items(user_id,key,kind,source_daily_spinner)
   values(uid,cosmetic_item.key,cosmetic_item.kind,p_request);
   reward:=jsonb_build_object(
    'kind','cosmetic',
    'category','cosmetic',
    'item',jsonb_build_object(
     'key',cosmetic_item.key,
     'kind',cosmetic_item.kind,
     'name',cosmetic_item.name,
     'symbol',cosmetic_item.symbol,
     'image_path',cosmetic_item.image_path
    )
   );
  else
   coin_amount:=case category$new$;
  updated:=replace(definition,old_text,new_text);
  if updated=definition then raise exception 'Could not add the cosmetic claim branch'; end if;
  definition:=updated;

  execute definition;
 elsif position('cosmetic_item public.bf_cosmetic_catalog;' in definition)=0 then
  raise exception 'Daily Spinner claim has an unexpected partial update';
 end if;
end
$claim_patch$;

notify pgrst,'reload schema';
commit;
