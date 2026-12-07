begin;

alter table public.bf_crate_types
  add column if not exists exclusive_card_ids uuid[] not null default '{}'::uuid[];

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.bf_crate_types'::regclass
      and conname='bf_crate_types_exclusive_card_ids_limit'
  ) then
    alter table public.bf_crate_types
      add constraint bf_crate_types_exclusive_card_ids_limit
      check (cardinality(exclusive_card_ids) <= 1000);
  end if;
end
$$;

create or replace view public.bf_crate_exclusive_card_options as
select
  a.id,
  a.name,
  a.element,
  a.power,
  a.rarity,
  a.species,
  a.art_seed,
  a.scientific_name,
  a.source_url,
  d.image_path,
  d.exclusive,
  d.retired,
  exists (
    select 1 from public.bf_custom_public_card_details custom
    where custom.catalog_id=a.id
  ) as is_public_custom,
  (
    d.exclusive
    and not d.retired
    and (
      exists (select 1 from public.bf_active_animal_catalog active where active.id=a.id)
      or exists (select 1 from public.bf_custom_public_card_details custom where custom.catalog_id=a.id)
    )
    and (
      not coalesce((select p.art_only from public.bf_catalog_presentation p where p.singleton),false)
      or nullif(btrim(d.image_path),'') is not null
    )
  ) as eligible
from public.bf_animal_catalog a
join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
where d.exclusive
   or exists (
     select 1 from public.bf_crate_types crate
     where a.id=any(crate.exclusive_card_ids)
   );

revoke all on public.bf_crate_exclusive_card_options from public,anon,authenticated;

create or replace function public.bf_crate_candidates(p_user uuid,p_key text,p_duplicate boolean)
returns table(catalog_id uuid,card_id uuid,rarity text,weight integer)
language sql stable security definer set search_path=public,pg_temp as $$
 with kind as (
   select * from public.bf_crate_types where key=p_key
 ), eligible as materialized (
   select a.id,a.name,a.element,a.power,a.rarity,a.species,a.art_seed,a.scientific_name,a.source_url
   from public.bf_random_reward_animal_pool(p_user) a
   union all
   select e.id,e.name,e.element,e.power,e.rarity,e.species,e.art_seed,e.scientific_name,e.source_url
   from public.bf_crate_exclusive_card_options e
   cross join kind k
   where p_key<>'fusion' and not k.fusion_only
     and e.exclusive and e.eligible and e.id=any(k.exclusive_card_ids)
     and (
       not e.is_public_custom
       or p_user is null
       or not exists (
         select 1 from public.bf_custom_reward_preferences preference
         where preference.user_id=p_user
           and preference.exclude_public_custom_cards
       )
     )
 ), candidates as (
   select a.id catalog_id,null::uuid card_id,a.rarity,
     case when k.rarity_weights is null then 1 else coalesce(k.rarity_weights[
       array_position(array['common','uncommon','rare','epic','mythical','legendary'],a.rarity)
     ],0) end weight
   from eligible a cross join kind k
   where not p_duplicate and p_key<>'fusion'
     and (k.element is null or a.element=k.element)
     and not exists (
       select 1 from public.cards c
       where c.owner_id=p_user and c.source_catalog_id=a.id
     )
   union all
   select c.source_catalog_id,c.id,c.rarity,
     case when k.rarity_weights is null then 1 else coalesce(k.rarity_weights[
       array_position(array['common','uncommon','rare','epic','mythical','legendary'],c.rarity)
     ],0) end
   from public.cards c cross join kind k
   where p_duplicate
     and not exists (
       select 1 from public.bf_shared_defaults retired_art
       where retired_art.identity=c.discovery_identity and retired_art.retired
     )
     and c.owner_id=p_user and c.category='Animal' and c.copies<99
     and (k.element is null or c.element=k.element)
     and (
       (
         p_key<>'fusion'
         and exists (select 1 from eligible a where a.id=c.source_catalog_id)
       )
       or (
         p_key='fusion'
         and (
           exists (select 1 from public.bf_random_reward_animal_pool(p_user) a where a.id=c.source_catalog_id)
           or (c.source_catalog_id is null and (
             not (select art_only from public.bf_catalog_presentation)
             or exists (
               select 1 from public.bf_shared_defaults d
               where d.identity=c.discovery_identity and d.image_path is not null
             )
           ))
         )
       )
     )
 )
 select * from candidates where weight>0
$$;

alter function public.bf_admin_crate_catalog() rename to bf_admin_crate_catalog_before_exclusive_412;

create function public.bf_admin_crate_catalog()
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb;options jsonb;
begin
  result:=public.bf_admin_crate_catalog_before_exclusive_412();
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',id,
    'name',name,
    'element',element,
    'power',power,
    'rarity',rarity,
    'image_path',image_path,
    'exclusive',exclusive,
    'retired',retired,
    'eligible',eligible
  ) order by name,id),'[]'::jsonb)
  into options
  from public.bf_crate_exclusive_card_options;
  return result||jsonb_build_object('exclusive_options',options);
end
$$;

revoke all on function public.bf_admin_crate_catalog() from public,anon,authenticated;
revoke all on function public.bf_admin_crate_catalog_before_exclusive_412() from public,anon,authenticated;
grant execute on function public.bf_admin_crate_catalog() to authenticated,service_role;

alter function public.bf_admin_save_crate(jsonb) rename to bf_admin_save_crate_before_exclusive_412;

create function public.bf_admin_save_crate(p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_key text;
  v_payload jsonb;
  v_ids uuid[]:='{}'::uuid[];
  v_previous_ids uuid[]:='{}'::uuid[];
  v_fusion_only boolean:=false;
begin
  if auth.uid() is null or not public.bf_is_admin() then
    raise exception 'Administrator access required';
  end if;
  if jsonb_typeof(p_payload)<>'object' then
    raise exception 'Invalid crate settings';
  end if;

  v_key:=nullif(p_payload->>'key','');
  if v_key is null then
    v_key:='custom_'||replace(gen_random_uuid()::text,'-','');
  end if;

  select coalesce(crate.exclusive_card_ids,'{}'::uuid[]),coalesce(crate.fusion_only,false)
  into v_previous_ids,v_fusion_only
  from public.bf_crate_types crate
  where crate.key=v_key;
  v_previous_ids:=coalesce(v_previous_ids,'{}'::uuid[]);
  v_fusion_only:=coalesce(v_fusion_only,false);

  if p_payload ? 'exclusive_card_ids' then
    if coalesce(jsonb_typeof(p_payload->'exclusive_card_ids'),'')<>'array' then
      raise exception 'Exclusive card selection must be a list';
    end if;
    if jsonb_array_length(p_payload->'exclusive_card_ids')>1000 then
      raise exception 'Choose up to 1,000 exclusive cards';
    end if;
    if exists (
      select 1 from jsonb_array_elements_text(p_payload->'exclusive_card_ids') e(value)
      where e.value is null
         or e.value !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    ) then
      raise exception 'The exclusive card selection contains an invalid card';
    end if;
    select coalesce(array_agg(e.value::uuid order by e.ordinality),'{}'::uuid[])
    into v_ids
    from jsonb_array_elements_text(p_payload->'exclusive_card_ids') with ordinality e(value,ordinality);
    if cardinality(v_ids)<>(select count(distinct selected.id) from unnest(v_ids) selected(id)) then
      raise exception 'Each exclusive card can only be selected once';
    end if;
  else
    v_ids:=v_previous_ids;
  end if;

  if v_fusion_only and cardinality(v_ids)>0 then
    raise exception 'Fusion-only crates cannot include exclusive animal cards';
  end if;
  if exists (
    select 1 from unnest(v_ids) selected(id)
    where not exists (
      select 1 from public.bf_crate_exclusive_card_options option
      where option.id=selected.id and option.exclusive and option.eligible
    )
    and not (selected.id=any(v_previous_ids))
  ) then
    raise exception 'Choose active exclusive cards from the shared animal catalog';
  end if;

  v_payload:=jsonb_set(p_payload,'{key}',to_jsonb(v_key),true);
  perform public.bf_admin_save_crate_before_exclusive_412(v_payload);
  update public.bf_crate_types
  set exclusive_card_ids=v_ids
  where key=v_key;
  if not found then raise exception 'Crate not found after saving';end if;
  return public.bf_admin_crate_catalog();
end
$$;

revoke all on function public.bf_admin_save_crate(jsonb) from public,anon,authenticated;
revoke all on function public.bf_admin_save_crate_before_exclusive_412(jsonb) from public,anon,authenticated;
grant execute on function public.bf_admin_save_crate(jsonb) to authenticated,service_role;

notify pgrst,'reload schema';
commit;
