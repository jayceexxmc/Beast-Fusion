begin;
set local lock_timeout = '5s';

alter table public.bf_crate_types
  add column if not exists fusion_only boolean not null default false;

do $migration$
declare changed integer;
begin
  update public.bf_crate_types
  set fusion_only = true
  where lower(name) = 'fusion crate';
  get diagnostics changed = row_count;
  if changed <> 1 then
    raise exception 'Expected one Fusion Crate in the crate catalog, found %', changed;
  end if;
end
$migration$;

comment on column public.bf_crate_types.fusion_only is
  'When true, this crate draws from the public fusion registry instead of the animal catalog.';

create or replace function public.bf_crate_fusion_candidates(p_user uuid, p_key text, p_duplicate boolean)
returns table(discovery_identity text, card_id uuid, rarity text, weight integer)
language sql stable security definer
set search_path = public, pg_temp
as $$
  with kind as (
    select * from public.bf_crate_types where key = p_key and fusion_only
  ), eligible as (
    select d.identity, d.rarity,
      case when k.rarity_weights is null then 1
        else coalesce(k.rarity_weights[array_position(array['common','uncommon','rare','epic','mythical','legendary'], d.rarity)], 0)
      end as weight
    from public.bf_discoveries d
    cross join kind k
    left join public.bf_shared_defaults art on art.identity = d.identity
    where d.kind = 'fusion'
      and not public.bf_catalog_retired(d.identity)
      and (
        not (select art_only from public.bf_catalog_presentation where singleton)
        or nullif(trim(art.image_path), '') is not null
      )
  )
  select e.identity, null::uuid, e.rarity, e.weight
  from eligible e
  where not p_duplicate
    and e.weight > 0
    and not exists (
      select 1 from public.cards c
      where c.owner_id = p_user and c.category = 'Fusion' and c.discovery_identity = e.identity
    )
  union all
  select c.discovery_identity, c.id, c.rarity,
    case when k.rarity_weights is null then 1
      else coalesce(k.rarity_weights[array_position(array['common','uncommon','rare','epic','mythical','legendary'], c.rarity)], 0)
    end
  from public.cards c
  cross join kind k
  join public.bf_discoveries d on d.kind = 'fusion' and d.identity = c.discovery_identity
  left join public.bf_shared_defaults art on art.identity = d.identity
  where p_duplicate
    and c.owner_id = p_user
    and c.category = 'Fusion'
    and c.copies < 99
    and not public.bf_catalog_retired(d.identity)
    and (
      not (select art_only from public.bf_catalog_presentation where singleton)
      or nullif(trim(art.image_path), '') is not null
    )
    and case when k.rarity_weights is null then 1
      else coalesce(k.rarity_weights[array_position(array['common','uncommon','rare','epic','mythical','legendary'], c.rarity)], 0)
    end > 0;
$$;

revoke all on function public.bf_crate_fusion_candidates(uuid, text, boolean) from public, anon, authenticated;

create or replace function public.bf_crate_config_before_dual_art_356(p_key text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  cfg jsonb;
  c public.bf_crate_types;
  uid uuid := auth.uid();
  unowned integer;
  capacity integer;
  total_capacity integer;
  eligible_fusions integer;
  ready boolean;
  starter_only boolean;
  fusion_only boolean;
begin
  cfg := public.bf_crate_config_before_admin_catalog(p_key);
  select * into c from public.bf_crate_types where key = p_key;
  if not found then raise exception 'Unknown crate'; end if;
  fusion_only := c.fusion_only;

  if fusion_only then
    select count(*)::integer into unowned
      from public.bf_crate_fusion_candidates(uid, p_key, false);
    select coalesce(sum(99 - k.copies), 0)::integer into capacity
      from public.bf_crate_fusion_candidates(uid, p_key, true) a
      join public.cards k on k.id = a.card_id;
    select count(*)::integer into eligible_fusions
      from public.bf_discoveries d
      left join public.bf_shared_defaults art on art.identity = d.identity
      where d.kind = 'fusion'
        and not public.bf_catalog_retired(d.identity)
        and (c.rarity_weights is null
          or coalesce(c.rarity_weights[array_position(array['common','uncommon','rare','epic','mythical','legendary'], d.rarity)], 0) > 0)
        and (
          not (select art_only from public.bf_catalog_presentation where singleton)
          or nullif(trim(art.image_path), '') is not null
        );
  else
    select coalesce((cfg->>'unowned_count')::integer, 0) into unowned;
    select coalesce(sum(99-k.copies), 0)::integer into capacity
      from public.bf_crate_candidates(uid, p_key, true) a
      join public.cards k on k.id=a.card_id;
    eligible_fusions := 0;
  end if;

  total_capacity := unowned + capacity;
  starter_only := p_key='fusion' and not exists (
    select 1
    from public.cards owned
    where owned.owner_id=uid
      and owned.category='Animal'
      and not exists (
        select 1 from public.bf_starter_species starter
        where starter.identity=owned.discovery_identity
      )
  );

  ready :=
    unowned >= c.guaranteed_new_cards
    and capacity >= c.guaranteed_duplicate_cards
    and total_capacity >= c.card_count
    and not starter_only;

  cfg := cfg || jsonb_build_object(
    'name', c.name,
    'key', c.key,
    'fusion_only', fusion_only,
    'catalog_size', case when fusion_only then eligible_fusions else coalesce((cfg->>'catalog_size')::integer, 0) end,
    'unowned_count', unowned,
    'cost', coalesce(
      c.fixed_cost,
      ceil((select crate_cost from public.bf_economy_rules) * c.cost_multiplier)::integer
    ),
    'element', c.element,
    'card_count', c.card_count,
    'guaranteed_new_cards', c.guaranteed_new_cards,
    'guaranteed_duplicate_cards', c.guaranteed_duplicate_cards,
    'duplicate_chance', c.duplicate_chance,
    'new_card_chance', 100 - c.duplicate_chance,
    'bonus_copy_chance', c.bonus_copy_chance,
    'food_min', c.food_min,
    'food_max', c.food_max,
    'fusion_cell_chance', c.fusion_cell_chance,
    'coins_min', c.coins_min,
    'coins_max', c.coins_max,
    'image_path', c.image_path,
    'bonus_drops', coalesce(c.bonus_drops, '[]'::jsonb),
    'enabled', c.enabled,
    'available', c.enabled and ready and (fusion_only or coalesce((cfg->>'available')::boolean, false)),
    'unavailable_reason', case
      when not c.enabled then 'This crate is not available right now.'
      when starter_only then 'Collect at least one non-starter animal to unlock the Duplicates Only Crate.'
      when total_capacity < c.card_count then 'There are not enough eligible cards or copies to fill this crate.'
      when unowned < c.guaranteed_new_cards then 'There are not enough new eligible cards available to fill this crate.'
      when capacity < c.guaranteed_duplicate_cards then 'There are not enough eligible copies available to fill this crate.'
      when not fusion_only and not coalesce((cfg->>'available')::boolean, false) then cfg->>'unavailable_reason'
      else null
    end,
    'draw_rule', case
      when fusion_only then 'Draws from the Bestiary Fusion Registry. Crate-pulled fusions are available only in the Fusion Crate.'
      when c.key='fusion' then 'All cards are guaranteed extra copies; no new species are awarded.'
      else c.guaranteed_new_cards || ' guaranteed new card(s), '
        || c.guaranteed_duplicate_cards || ' guaranteed duplicate(s); remaining cards each roll '
        || c.duplicate_chance || '% duplicate / ' || (100-c.duplicate_chance)
        || '% new. If new cards run out, remaining draws may be duplicates.'
    end
  );
  return cfg;
end
$$;

create or replace function public.bf_grant_crate_cards(p_user uuid, p_key text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
 cfg jsonb;
 i integer;
 is_duplicate boolean;
 pick record;
 template public.bf_animal_catalog;
 fusion_template public.bf_discoveries;
 owned public.cards;
 shared_name text;
 shared_image_path text;
 previous_rank_grant text;
 fusion_only boolean;
 result jsonb:='[]'::jsonb;
 crate_weights integer[];
 use_rarity_chances boolean;
begin
 if p_user is distinct from auth.uid() then raise exception 'Not your collection';end if;
 cfg:=public.bf_crate_config(p_key);
 if not coalesce((cfg->>'available')::boolean,false) then raise exception '%',cfg->>'unavailable_reason';end if;
 fusion_only:=coalesce((cfg->>'fusion_only')::boolean,false);
 select rarity_weights into crate_weights from public.bf_crate_types where key=p_key;
 use_rarity_chances:=p_key=any(array['wild','air','earth','water','enchanted','mythic']) and crate_weights is not null;
 for i in 1..(cfg->>'card_count')::integer loop
  is_duplicate:=i<=(cfg->>'guaranteed_duplicate_cards')::integer
   or(i>(cfg->>'guaranteed_duplicate_cards')::integer+(cfg->>'guaranteed_new_cards')::integer
    and public.bf_random_int(100)<(cfg->>'duplicate_chance')::integer);
  if fusion_only then
   with candidates as materialized(
    select c.*,false duplicate from public.bf_crate_fusion_candidates(p_user,p_key,false)c
    union all
    select c.*,true duplicate from public.bf_crate_fusion_candidates(p_user,p_key,true)c
   ), preferred as(
    select case when exists(select 1 from candidates where duplicate=is_duplicate) then is_duplicate else not is_duplicate end duplicate
   ), thresholds as materialized(
    select c.*,sum(c.weight) over(order by c.discovery_identity,c.card_id) threshold
     from candidates c join preferred using(duplicate)
   ), roll as materialized(
    select public.bf_random_int(t.total) value from(select max(threshold)::integer total from thresholds)t where t.total>0
   )
   select t.discovery_identity,t.card_id,t.rarity,t.weight,t.duplicate into pick
    from thresholds t cross join roll where t.threshold>roll.value order by t.threshold limit 1;
  elsif use_rarity_chances then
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
  elsif fusion_only then
   select * into fusion_template from public.bf_discoveries
    where kind='fusion' and identity=pick.discovery_identity;
   if not found then raise exception 'That fusion is no longer available';end if;
   select d.name,d.image_path into shared_name,shared_image_path
    from public.bf_shared_defaults d where d.identity=fusion_template.identity;
   previous_rank_grant:=coalesce(current_setting('bf.rank_reward_grant',true),'');
   perform set_config('bf.rank_reward_grant',p_user::text,true);
   insert into public.cards(
    owner_id,name,element,secondary_element,tertiary_element,power,category,rarity,
    species,art_seed,description,recipe,discovery_identity,shared_name,shared_image_path,
    copies,fusion_duplicate_confirmed
   ) values(
    p_user,coalesce(shared_name,fusion_template.name),fusion_template.element,fusion_template.secondary_element,
    fusion_template.tertiary_element,fusion_template.power,'Fusion',fusion_template.rarity,
    fusion_template.species,coalesce(fusion_template.art_seed,0),'Found in a Fusion Crate.',
    jsonb_build_object('parents','[]'::jsonb,'ingredients',coalesce(fusion_template.recipe->'ingredients','[]'::jsonb)),
    fusion_template.identity,coalesce(shared_name,fusion_template.name),shared_image_path,1,true
   ) returning * into owned;
   perform set_config('bf.rank_reward_grant',previous_rank_grant,true);
  else
   select * into template from public.bf_animal_catalog where id=pick.catalog_id;
   insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
   values(p_user,left(template.name,40),template.element,template.power,'Animal',template.rarity,template.id,template.species,template.art_seed,
    'An animal found in a crate. Rarity is cosmetic; Power never scales with rarity or level.') returning * into owned;
  end if;
  result:=result||jsonb_build_array(to_jsonb(owned));
 end loop;
 return result;
end
$$;

notify pgrst, 'reload schema';
commit;
