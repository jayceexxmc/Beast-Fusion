begin;
set local lock_timeout='5s';

-- An exclusive catalog animal remains visible and owned copies remain usable,
-- but it is not eligible for any generic random card reward.
alter table public.bf_shared_defaults
 add column if not exists exclusive boolean not null default false;

create or replace view public.bf_crate_animal_pool as
 select a.* from public.bf_active_animal_catalog a
 where not coalesce((select d.exclusive from public.bf_shared_defaults d
   where d.identity='animal:'||a.id::text),false)
  and (
   not (select art_only from public.bf_catalog_presentation where singleton)
   or exists(select 1 from public.bf_shared_defaults d
    where d.identity='animal:'||a.id::text and nullif(trim(d.image_path),'') is not null)
  );
revoke all on public.bf_crate_animal_pool from public,anon,authenticated;

-- Illustrated card rewards use the same active, art-curated, non-exclusive
-- random pool as crates. The artwork requirement remains unconditional.
create or replace function public.bf_illustrated_reward_pool(p_user uuid)
returns setof public.bf_animal_catalog
language sql stable security definer set search_path=public,pg_temp as $$
 select a.*
 from public.bf_crate_animal_pool a
 join public.bf_shared_defaults art
  on art.identity='animal:'||a.id::text and nullif(trim(art.image_path),'') is not null
 where p_user is not null
  and (
   not exists(select 1 from public.cards owned where owned.owner_id=p_user and owned.source_catalog_id=a.id)
   or exists(select 1 from public.cards owned
    where owned.owner_id=p_user and owned.source_catalog_id=a.id and owned.copies<99)
  )
$$;
revoke all on function public.bf_illustrated_reward_pool(uuid) from public,anon,authenticated;

-- Keep exclusive status visible in both catalog list RPCs used by Admin Catalog
-- and the Raid parent picker.
do $patch$
declare signature text;definition text;anchor text;
begin
 foreach signature in array array[
  'public.bf_admin_catalog_list(text,text,integer,boolean)',
  'public.bf_admin_catalog_filtered(text,text,integer,boolean,text,text)'
 ] loop
  definition:=pg_get_functiondef(signature::regprocedure);
  anchor:='coalesce(s.retired,false) retired';
  if strpos(definition,anchor)=0 then
   raise exception 'Unexpected Admin Catalog projection in %',signature;
  end if;
  execute replace(definition,anchor,anchor||',coalesce(s.exclusive,false) exclusive');
 end loop;
end
$patch$;

create function public.bf_admin_set_animal_exclusive(p_identity text,p_exclusive boolean)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 if p_identity is null or p_exclusive is null
  or not exists(select 1 from public.bf_animal_catalog where 'animal:'||id::text=p_identity) then
  raise exception 'Choose an animal catalog card and an exclusive setting';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('bf-catalog-presentation',0));
 insert into public.bf_shared_defaults(identity,exclusive)
  values(p_identity,p_exclusive)
  on conflict(identity) do update set exclusive=excluded.exclusive,updated_at=clock_timestamp();
 return jsonb_build_object('ok',true,'identity',p_identity,'exclusive',p_exclusive);
end
$$;
revoke all on function public.bf_admin_set_animal_exclusive(text,boolean) from public,anon,authenticated;

create or replace function public.bf_admin_create_animal(p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare exclusive_value boolean:=false;result jsonb;
begin
 if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 if jsonb_typeof(p_payload) is distinct from 'object'
  or (p_payload?'exclusive' and jsonb_typeof(p_payload->'exclusive') is distinct from 'boolean') then
  raise exception 'Invalid animal card settings';
 end if;
 exclusive_value:=coalesce((p_payload->>'exclusive')::boolean,false);
 perform pg_advisory_xact_lock(hashtextextended('bf-catalog-presentation',0));
 result:=public.bf_admin_action('create_animal',p_payload-'exclusive');
 if exclusive_value then
  perform public.bf_admin_set_animal_exclusive(result->>'identity',true);
 end if;
 return result||jsonb_build_object('exclusive',exclusive_value);
end
$$;
revoke all on function public.bf_admin_create_animal(jsonb) from public,anon;
grant execute on function public.bf_admin_create_animal(jsonb) to authenticated;

create function public.bf_admin_update_animal(
 p_identity text,p_element text,p_power integer,p_rarity text,p_exclusive boolean,p_update_stats boolean
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb:='{"updated_cards":0}'::jsonb;setting jsonb;
begin
 if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 if p_update_stats is null or p_exclusive is null then raise exception 'Choose valid animal settings';end if;
 if p_update_stats then
  if p_element is null or p_power is null or p_rarity is null then raise exception 'Provide all animal stats to update';end if;
  result:=public.bf_admin_update_card(p_identity,p_element,p_power,p_rarity);
 elsif p_element is not null or p_power is not null or p_rarity is not null then
  raise exception 'Animal stats must be omitted when no stat update was requested';
 end if;
 setting:=public.bf_admin_set_animal_exclusive(p_identity,p_exclusive);
 return result||jsonb_build_object('exclusive',p_exclusive);
end
$$;
revoke all on function public.bf_admin_update_animal(text,text,integer,text,boolean,boolean) from public,anon;
grant execute on function public.bf_admin_update_animal(text,text,integer,text,boolean,boolean) to authenticated;

-- Admin-selected crate bonus cards are explicit rewards, not random pulls.
-- Keep them selectable even though the general crate pool excludes them.
do $patch$
declare definition text;pool_anchor text;label_anchor text;
begin
 definition:=pg_get_functiondef('public.bf_crate_reward_options()'::regprocedure);
 pool_anchor:='from public.bf_crate_animal_pool a';
 label_anchor:=$old$a.name||' · '||a.rarity||' · Power '||a.power$old$;
 if strpos(definition,pool_anchor)=0 or strpos(definition,label_anchor)=0 then
  raise exception 'Unexpected explicit crate reward options; inspect before enabling exclusive cards';
 end if;
 definition:=replace(definition,pool_anchor,'from public.bf_active_animal_catalog a');
 definition:=replace(definition,label_anchor,
  $new$a.name||' · '||a.rarity||' · Power '||a.power||case when d.exclusive then ' · Exclusive reward-only' else '' end$new$);
 execute definition;

 definition:=pg_get_functiondef('public.bf_crate_bonus_item_drops()'::regprocedure);
 if strpos(definition,'from public.bf_crate_animal_pool a')=0 then
  raise exception 'Unexpected explicit crate card grant; inspect before enabling exclusive cards';
 end if;
 execute replace(definition,'from public.bf_crate_animal_pool a','from public.bf_active_animal_catalog a');
end
$patch$;

-- Ranked champion templates select an animal identity as their base card.
-- Keep that implicit, randomly selected prize out of the exclusive pool.
do $patch$
declare definition text;old text:=$old$select * into a from public.bf_active_animal_catalog order by (rarity='mythical') desc,id limit 1;$old$;
begin
 definition:=pg_get_functiondef('public.bf_ranked_settle()'::regprocedure);
 if strpos(definition,old)=0 then raise exception 'Unexpected Ranked reward animal selector';end if;
 execute replace(definition,old,
  $new$select * into a from public.bf_active_animal_catalog a
   where not coalesce((select d.exclusive from public.bf_shared_defaults d where d.identity='animal:'||a.id::text),false)
   order by (rarity='mythical') desc,id limit 1;$new$);
end
$patch$;

-- Blessed Crate's randomized triple-Mythic fusion may use artless ingredients,
-- but exclusive cards are not eligible to appear as randomly selected inputs.
create or replace function public.bf_mythic_triple_fusion_candidates()
returns table(air_id uuid,earth_id uuid,water_id uuid,discovery_identity text)
language sql stable security definer set search_path=public,pg_temp as $$
 with combinations as (
  select air.id as air_id,earth.id as earth_id,water.id as water_id,
   'fusion:'||public.bf_hash_token((
    select jsonb_agg(identity order by identity)::text
    from unnest(array[
     'animal:'||air.id::text,
     'animal:'||earth.id::text,
     'animal:'||water.id::text
    ]) as identities(identity)
   )) as discovery_identity
  from public.bf_animal_catalog air
  join public.bf_active_animal_catalog active_air on active_air.id=air.id
  cross join public.bf_animal_catalog earth
  join public.bf_active_animal_catalog active_earth on active_earth.id=earth.id
  cross join public.bf_animal_catalog water
  join public.bf_active_animal_catalog active_water on active_water.id=water.id
  where air.rarity='mythical' and air.element='Air'
   and earth.rarity='mythical' and earth.element='Earth'
   and water.rarity='mythical' and water.element='Water'
   and not coalesce((select d.exclusive from public.bf_shared_defaults d where d.identity='animal:'||air.id::text),false)
   and not coalesce((select d.exclusive from public.bf_shared_defaults d where d.identity='animal:'||earth.id::text),false)
   and not coalesce((select d.exclusive from public.bf_shared_defaults d where d.identity='animal:'||water.id::text),false)
 )
 select c.air_id,c.earth_id,c.water_id,c.discovery_identity
 from combinations c
 where not exists(
  select 1 from public.bf_discoveries d
  where d.kind='fusion' and d.identity=c.discovery_identity
 )
$$;

-- Store the selected animal card in each Room Raid reward snapshot. This is an
-- explicit admin choice and intentionally permits exclusive cards.
create function public.bf_room_raid_animal_card_reward(p_rewards jsonb)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare raw_id text;card_id uuid;card_data jsonb;
begin
 if p_rewards is null or jsonb_typeof(p_rewards) is distinct from 'object' then
  raise exception 'Raid rewards required';
 end if;
 raw_id:=nullif(trim(p_rewards->>'catalog_card_id'),'');
 if raw_id is null then
  return (p_rewards-'catalog_card')||jsonb_build_object('catalog_card_id',null);
 end if;
 if raw_id!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
  raise exception 'Choose an animal card from the catalog';
 end if;
 card_id:=raw_id::uuid;
 perform pg_advisory_xact_lock_shared(hashtextextended('bf-catalog-presentation',0));
 select jsonb_build_object(
   'id',a.id,'identity','animal:'||a.id::text,'name',coalesce(d.name,a.name),
   'element',coalesce(d.element,a.element),'power',coalesce(d.power,a.power),
   'rarity',coalesce(d.rarity,a.rarity),'species',a.species,'art_seed',a.art_seed,
   'image_path',d.image_path,'exclusive',coalesce(d.exclusive,false)
  )
  into card_data
  from public.bf_animal_catalog a
  left join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
  where a.id=card_id and not coalesce(d.retired,false);
 if card_data is null then raise exception 'Choose an active animal catalog card';end if;
 return (p_rewards-'catalog_card')||jsonb_build_object('catalog_card_id',card_id,'catalog_card',card_data);
end
$$;
revoke all on function public.bf_room_raid_animal_card_reward(jsonb) from public,anon,authenticated;

create function public.bf_room_raid_award_animal_card(p_user uuid,p_reward jsonb)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare item jsonb:=p_reward->'catalog_card';card_id uuid;owned public.cards;name_value text;element_value text;
 power_value integer;rarity_value text;species_value text;seed_value integer;
begin
 if nullif(p_reward->>'catalog_card_id','') is null then return p_reward;end if;
 if jsonb_typeof(item) is distinct from 'object' then raise exception 'Configured Raid card reward is invalid; entitlement is retained';end if;
 card_id:=(p_reward->>'catalog_card_id')::uuid;
 if item->>'id' is distinct from card_id::text or item->>'identity' is distinct from 'animal:'||card_id::text then
  raise exception 'Configured Raid card reward changed; entitlement is retained';
 end if;
 name_value:=left(item->>'name',40);element_value:=item->>'element';power_value:=(item->>'power')::integer;
 rarity_value:=item->>'rarity';species_value:=left(coalesce(item->>'species',item->>'name'),120);
 seed_value:=nullif(item->>'art_seed','')::integer;
 if name_value is null or element_value not in('Air','Water','Earth') or power_value not between 0 and 10
  or rarity_value not in('common','uncommon','rare','epic','legendary','mythical') then
  raise exception 'Configured Raid card reward has invalid stats; entitlement is retained';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('crate-card:'||p_user::text||':'||card_id::text,0));
 select * into owned from public.cards where owner_id=p_user and source_catalog_id=card_id for update;
 if found then
  if owned.copies>=99 then raise exception 'Your copy limit is full; your Raid reward is retained';end if;
  update public.cards set copies=copies+1 where id=owned.id returning * into owned;
 else
  insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description,copies)
   values(p_user,name_value,element_value,power_value,'Animal',rarity_value,card_id,species_value,seed_value,
    'An animal card earned as an explicit Room Raid reward.',1)
   returning * into owned;
 end if;
 return p_reward||jsonb_build_object('catalog_card_claim',jsonb_build_object('card_id',owned.id,'copies_added',1));
end
$$;
revoke all on function public.bf_room_raid_award_animal_card(uuid,jsonb) from public,anon,authenticated;

-- Compose with the existing reward normalization and preserve the claim's
-- transaction, request receipt, and cosmetic reward behavior.
do $patch$
declare definition text;old text;replacement text;
begin
 definition:=pg_get_functiondef('public.bf_admin_room_raid_save(jsonb)'::regprocedure);
 old:='rewards_value:=public.bf_room_raid_cosmetic_rewards(rewards_value);';
 if strpos(definition,old)=0 then raise exception 'Unexpected Room Raid reward normalization';end if;
 definition:=replace(definition,old,
  'rewards_value:=public.bf_room_raid_animal_card_reward(public.bf_room_raid_cosmetic_rewards(rewards_value));');
 execute definition;

 definition:=pg_get_functiondef('public.bf_room_raid_claim_reward(uuid,uuid)'::regprocedure);
 old:='reward:=public.bf_room_raid_cosmetic_rewards(r.raid->''rewards'');';
 if strpos(definition,old)=0 then raise exception 'Unexpected Room Raid claim reward snapshot';end if;
 replacement:=old||chr(10)||' reward:=public.bf_room_raid_award_animal_card(p_user,reward);';
 execute replace(definition,old,replacement);
end
$patch$;

notify pgrst,'reload schema';
commit;
