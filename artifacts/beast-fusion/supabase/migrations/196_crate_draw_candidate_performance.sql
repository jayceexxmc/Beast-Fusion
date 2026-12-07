begin;
set local lock_timeout='5s';

-- Every draw must see updated ownership/copy counts, but scanning the same two
-- eligibility pools five or six times within that draw is unnecessary.
create or replace function public.bf_grant_crate_cards(p_user uuid,p_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
 cfg jsonb; i integer; is_duplicate boolean; pick record;
 template public.bf_animal_catalog; owned public.cards;
 result jsonb:='[]'::jsonb; crate_weights integer[]; use_rarity_chances boolean;
begin
 if p_user is distinct from auth.uid() then raise exception 'Not your collection';end if;
 cfg:=public.bf_crate_config(p_key);
 if not coalesce((cfg->>'available')::boolean,false) then raise exception '%',cfg->>'unavailable_reason';end if;
 select rarity_weights into crate_weights from public.bf_crate_types where key=p_key;
 use_rarity_chances:=p_key=any(array['wild','air','earth','water','enchanted','mythic']) and crate_weights is not null;
 for i in 1..(cfg->>'card_count')::integer loop
  is_duplicate:=i<=(cfg->>'guaranteed_duplicate_cards')::integer
   or(i>(cfg->>'guaranteed_duplicate_cards')::integer+(cfg->>'guaranteed_new_cards')::integer
    and public.bf_random_int(100)<(cfg->>'duplicate_chance')::integer);
  if use_rarity_chances then
   with candidates as materialized(
    select c.*,false duplicate from public.bf_crate_candidates(p_user,p_key,false)c
    union all
    select c.*,true duplicate from public.bf_crate_candidates(p_user,p_key,true)c
   ), tiers as materialized(
    select rarity,max(weight)::integer weight from candidates group by rarity
   ), thresholds as(
    select rarity,sum(weight) over(order by case rarity when 'common' then 1 when 'uncommon' then 2
     when 'rare' then 3 when 'epic' then 4 when 'mythical' then 5 when 'legendary' then 6 end) threshold from tiers
   ), roll as materialized(
    select public.bf_random_int(t.total) value from(select sum(weight)::integer total from tiers)t where t.total>0
   ), chosen as materialized(
    select rarity from thresholds cross join roll where threshold>roll.value order by threshold limit 1
   )
   select c.* into pick from candidates c join chosen using(rarity)
    order by(c.duplicate=is_duplicate)desc,gen_random_uuid() limit 1;
  else
   with candidates as materialized(
    select c.*,false duplicate from public.bf_crate_candidates(p_user,p_key,false)c
    union all
    select c.*,true duplicate from public.bf_crate_candidates(p_user,p_key,true)c
   ), preferred as(
    select case when exists(select 1 from candidates where duplicate=is_duplicate) then is_duplicate else not is_duplicate end duplicate
   ), thresholds as materialized(
    select c.*,sum(c.weight) over(order by coalesce(c.card_id,c.catalog_id)) threshold
     from candidates c join preferred using(duplicate)
   ), roll as materialized(
    select public.bf_random_int(t.total) value from(select max(threshold)::integer total from thresholds)t where t.total>0
   )
   select t.catalog_id,t.card_id,t.rarity,t.weight,t.duplicate into pick from thresholds t cross join roll
    where t.threshold>roll.value order by t.threshold limit 1;
  end if;
  if not found then raise exception 'No eligible cards remain; no coins were spent';end if;
  if pick.duplicate then
   select * into owned from public.cards where id=pick.card_id and owner_id=p_user for update;
   if owned.id is null or owned.copies>=99 then raise exception 'Copy limit changed; retry with a new request';end if;
   update public.cards set copies=copies+1 where id=owned.id returning * into owned;
  else
   select * into template from public.bf_animal_catalog where id=pick.catalog_id;
   insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
   values(p_user,left(template.name,40),template.element,template.power,'Animal',template.rarity,template.id,template.species,template.art_seed,
    'An animal found in a crate. Rarity is cosmetic; Power never scales with rarity or level.') returning * into owned;
  end if;
  result:=result||jsonb_build_array(to_jsonb(owned));
 end loop;
 return result;
end $$;

-- Existing inventory-opening receipts, wallet locks, bonus rolls and complete
-- transaction rollback remain unchanged.
notify pgrst,'reload schema';
commit;
