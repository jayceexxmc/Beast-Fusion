begin;
alter table public.bf_shared_defaults
 add column retired boolean not null default false,
 add column element text check(element in('Air','Water','Earth')),
 add column power integer check(power between 0 and 10),
 add column rarity text check(rarity in('common','uncommon','rare','epic','mythical'));

create function public.bf_catalog_retired(p_identity text) returns boolean language sql stable
security definer set search_path=public,pg_temp as $$
 select coalesce((select retired from public.bf_shared_defaults where identity=p_identity),false)
$$;
revoke all on function public.bf_catalog_retired(text) from public,anon,authenticated;
create view public.bf_active_animal_catalog as
 select a.* from public.bf_animal_catalog a where not public.bf_catalog_retired('animal:'||a.id::text);
revoke all on public.bf_active_animal_catalog from public,anon,authenticated;

create or replace view public.bf_crate_animal_pool as
 select a.* from public.bf_active_animal_catalog a where
 not (select art_only from public.bf_catalog_presentation where singleton)
 or exists(select 1 from public.bf_shared_defaults s where s.identity='animal:'||a.id::text and nullif(trim(s.image_path),'') is not null);

create function public.bf_catalog_require_identity(p_identity text) returns void language plpgsql
security definer set search_path=public,pg_temp as $$
begin
 if p_identity is null or not (
  exists(select 1 from public.bf_animal_catalog where 'animal:'||id::text=p_identity)
  or exists(select 1 from public.bf_discoveries where identity=p_identity and kind='fusion')
  or exists(select 1 from public.bf_starter_species where identity=p_identity))
 then raise exception 'Unknown catalog card';end if;
end $$;
revoke all on function public.bf_catalog_require_identity(text) from public,anon,authenticated;

create function public.bf_admin_update_card(p_identity text,p_element text,p_power integer,p_rarity text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare who record;n integer;affected integer:=0;previous text:=coalesce(current_setting('bf.rank_reward_grant',true),'');
begin
 if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 perform public.bf_catalog_require_identity(p_identity);
 if p_element is null or p_element not in('Air','Water','Earth') or p_power is null or p_power not between 0 and 10
  or p_rarity is null or p_rarity not in('common','uncommon','rare','epic','mythical') then raise exception 'Choose a valid element, rarity and integer Power from 0 to 10';end if;
 if p_rarity<>'mythical' and exists(select 1 from public.cards where discovery_identity=p_identity and tertiary_element is not null)
  then raise exception 'Triple-element copies must remain Mythical';end if;
 perform pg_advisory_xact_lock(hashtextextended('bf-catalog-presentation',0));
 update public.bf_animal_catalog set element=p_element,power=p_power,rarity=p_rarity where 'animal:'||id::text=p_identity;
 update public.bf_discoveries set secondary_element=case when secondary_element=p_element then element else secondary_element end,
  element=p_element,power=p_power,rarity=p_rarity where identity=p_identity and kind='fusion';
 update public.bf_starter_species set element=p_element,power=p_power where identity=p_identity;
 insert into public.bf_shared_defaults(identity,element,power,rarity) values(p_identity,p_element,p_power,p_rarity)
  on conflict(identity) do update set element=excluded.element,power=excluded.power,rarity=excluded.rarity,updated_at=clock_timestamp();
 -- Keep copies, IDs, recipe, progression, private art and cosmetics. Swapping
 -- a conflicting secondary/tertiary element preserves distinct fusion elements.
 for who in select owner_id,min(created_at) earliest from public.cards where discovery_identity=p_identity
  group by owner_id order by min(created_at),owner_id loop
  perform set_config('bf.rank_reward_grant',who.owner_id::text,true);
  update public.cards set
   secondary_element=case when secondary_element=p_element then element else secondary_element end,
   tertiary_element=case when tertiary_element=p_element then element else tertiary_element end,
   element=p_element,power=p_power,rarity=p_rarity
   where discovery_identity=p_identity and owner_id=who.owner_id;
  get diagnostics n=row_count;affected:=affected+n;
 end loop;
 perform set_config('bf.rank_reward_grant',previous,true);
 return jsonb_build_object('ok',true,'identity',p_identity,'updated_cards',affected);
exception when others then perform set_config('bf.rank_reward_grant',previous,true);raise;
end $$;

create function public.bf_admin_retire_card(p_identity text,p_retired boolean)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 perform public.bf_catalog_require_identity(p_identity);
 if p_retired is null then raise exception 'Choose remove or restore';end if;
 perform pg_advisory_xact_lock(hashtextextended('bf-catalog-presentation',0));
 insert into public.bf_shared_defaults(identity,retired) values(p_identity,p_retired)
  on conflict(identity) do update set retired=excluded.retired,updated_at=clock_timestamp();
 return jsonb_build_object('ok',true,'identity',p_identity,'retired',p_retired);
end $$;
revoke all on function public.bf_admin_update_card(text,text,integer,text),public.bf_admin_retire_card(text,boolean) from public,anon;
grant execute on function public.bf_admin_update_card(text,text,integer,text),public.bf_admin_retire_card(text,boolean) to authenticated;

-- Starter templates and newly awarded animal copies honor explicit admin stats.
-- Player-created fusions still keep the chosen recipe-derived traits.
create function public.bf_curated_animal_insert() returns trigger language plpgsql
set search_path=public,pg_temp as $$
declare s public.bf_shared_defaults;
begin
 if new.category='Animal' and current_user not in('authenticated','anon') then
  select * into s from public.bf_shared_defaults where identity=new.discovery_identity;
  new.element:=coalesce(s.element,new.element);new.power:=coalesce(s.power,new.power);new.rarity:=coalesce(s.rarity,new.rarity);
 end if;
 return new;
end $$;
revoke all on function public.bf_curated_animal_insert() from public,anon,authenticated;
create trigger bf_z_curated_animal before insert on public.cards for each row execute function public.bf_curated_animal_insert();

create function public.bf_admin_catalog_list(p_kind text,p_search text,p_page integer,p_retired boolean)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;total bigint;pattern text;
begin
 if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 if p_kind not in('animal','fusion','starter') or p_page is null or p_page<0 or p_page>100000 or length(p_search)>100 then raise exception 'Invalid catalog filter';end if;
 pattern:='%'||replace(replace(coalesce(p_search,''),'%',''),'_','')||'%';
 with items as(
  select a.id::text id,'animal:'||a.id::text identity,a.name,a.element,null::text secondary_element,a.power,a.rarity,a.art_seed,'Animal'::text category
   from public.bf_animal_catalog a where p_kind='animal'
  union all select f.id::text,f.identity,f.name,f.element,f.secondary_element,f.power,f.rarity,f.art_seed,'Fusion'
   from public.bf_discoveries f where p_kind='fusion' and f.kind='fusion'
  union all select s.identity,s.identity,s.name,s.element,null::text,s.power,'common',null::integer,'Animal'
   from public.bf_starter_species s where p_kind='starter'
 ),filtered as(
  select i.id,i.identity,coalesce(s.name,i.name) name,coalesce(s.element,i.element) element,i.secondary_element,
   coalesce(s.power,i.power) power,coalesce(s.rarity,i.rarity) rarity,i.art_seed,i.category,s.image_path shared_image_path,coalesce(s.retired,false) retired
   from items i left join public.bf_shared_defaults s using(identity)
   where coalesce(s.retired,false)=p_retired and coalesce(s.name,i.name) ilike pattern
 ),page as(select * from filtered order by name,id limit 40 offset p_page*40)
 select (select count(*) from filtered),coalesce((select jsonb_agg(to_jsonb(page)) from page),'[]') into total,result;
 return jsonb_build_object('entries',result,'total',total);
end $$;
revoke all on function public.bf_admin_catalog_list(text,text,integer,boolean) from public,anon,authenticated;
create or replace function public.bf_admin_catalog(p_kind text,p_search text,p_page integer) returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
 select public.bf_admin_catalog_list(p_kind,p_search,p_page,false)
$$;
create function public.bf_admin_removed_catalog(p_kind text,p_search text,p_page integer) returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
 select public.bf_admin_catalog_list(p_kind,p_search,p_page,true)
$$;
revoke all on function public.bf_admin_removed_catalog(text,text,integer) from public,anon;
grant execute on function public.bf_admin_removed_catalog(text,text,integer) to authenticated;

-- Patch inspected current definitions, not superseded migration copies.
do $$declare d text;signature text;begin
 d:=pg_get_functiondef('public.bf_bestiary(text,text,text,text,integer)'::regprocedure);
 if position('select * from items where' in d)=0 then raise exception 'Unexpected Bestiary definition';end if;
 d:=replace(d,'select * from items where','select * from items where not public.bf_catalog_retired(identity) and');
 execute d;
 d:=pg_get_functiondef('public.bf_crate_candidates(uuid,text,boolean)'::regprocedure);
 if position('where p_duplicate and c.owner_id' in d)=0 then raise exception 'Unexpected crate candidate definition';end if;
 d:=replace(d,'where p_duplicate and c.owner_id','where p_duplicate and not public.bf_catalog_retired(c.discovery_identity) and c.owner_id');execute d;
 -- Remove retired species from randomly generated rewards, odds and minigames.
 foreach signature in array array[
  'public.bf_mini_animals()','public.bf_care_action(text,jsonb)','public.bf_care_level_loot(uuid,uuid)',
  'public.bf_reward_odds_pre_variants()','public.bf_economy_state_base()','public.bf_ranked_settle()'
 ] loop
  d:=pg_get_functiondef(signature::regprocedure);
  if position('from public.bf_animal_catalog' in d)=0 then raise exception 'Unexpected catalog selection: %',signature;end if;
  d:=replace(d,'from public.bf_animal_catalog','from public.bf_active_animal_catalog');execute d;
 end loop;
 d:=pg_get_functiondef('public.bf_admin_catalog_presentation(boolean)'::regprocedure);
 d:=replace(d,'from public.bf_animal_catalog','from public.bf_active_animal_catalog');execute d;
end $$;

-- Variants of removed parents cannot be awarded as crate bonus drops.
do $$declare d text;begin
 select definition into d from pg_views where schemaname='public' and viewname='bf_crate_variant_pool';
 if d is null then raise exception 'Missing variant pool';end if;
 execute 'create or replace view public.bf_crate_variant_pool as select v.* from ('||rtrim(d,';')||') v where not public.bf_catalog_retired(v.parent_identity)';
end $$;
commit;
