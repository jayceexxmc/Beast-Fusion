-- Keep reward selection, probabilities, player eligibility and settlement unchanged.
-- Read shared defaults once per animal and player context once per statement.
begin;

do $$
declare definition text:=pg_get_viewdef('public.bf_crate_animal_pool'::regclass,true);
begin
  if position('bf_active_animal_catalog' in definition)=0
    and position('WITH context AS MATERIALIZED' in definition)=0 then
    raise exception 'Unexpected reward pool definition; no changes applied';
  end if;
end $$;

create or replace view public.bf_crate_animal_pool as
with context as materialized (
  select coalesce(auth.uid(),nullif(current_setting('bf.reward_user_id',true),'')::uuid) uid,
    (select p.art_only from public.bf_catalog_presentation p where p.singleton) art_only
), preferences as materialized (
  select coalesce((
    select p.exclude_public_custom_cards from public.bf_custom_reward_preferences p
    where p.user_id=context.uid
  ),false) exclude_custom
  from context
), graded as materialized (
  select c.source_catalog_id
  from public.cards c
  join public.bf_card_grades g on g.card_id=c.id and g.owner_id=c.owner_id
  cross join context
  where c.owner_id=context.uid
)
select a.id,a.name,a.element,a.power,a.rarity,a.species,a.art_seed,a.scientific_name,a.source_url
from public.bf_animal_catalog a
cross join context
cross join preferences
left join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
left join public.bf_custom_public_card_details custom on custom.catalog_id=a.id
where not coalesce(d.retired,false)
  and not coalesce(d.exclusive,false)
  -- Public custom cards historically require an approved shared-default row.
  and (custom.catalog_id is null or d.identity is not null)
  and (not context.art_only or nullif(trim(d.image_path),'') is not null)
  and (custom.catalog_id is null or not preferences.exclude_custom)
  and not exists(select 1 from graded where graded.source_catalog_id=a.id);

-- A draw needs both new and duplicate choices. Build eligibility once, not once
-- for each branch. Derive this internal helper from the canonical live routine
-- so crate-specific exclusions and per-card weights stay exactly the same.
do $$
declare
  definition text;
  grant_definition text;
  old_choices text:='select c.*,false duplicate from public.bf_crate_candidates(p_user,p_key,false)c'
    ||chr(10)||'    union all'||chr(10)
    ||'    select c.*,true duplicate from public.bf_crate_candidates(p_user,p_key,true)c';
begin
  definition:=pg_get_functiondef('public.bf_crate_candidates(uuid,text,boolean)'::regprocedure);
  if position('where not p_duplicate and p_key' in definition)=0
    or position('where p_duplicate' in definition)=0
    or position('end weight' in definition)=0 then
    raise exception 'Unexpected crate candidates definition; no changes applied';
  end if;
  definition:=replace(definition,
    'FUNCTION public.bf_crate_candidates(p_user uuid, p_key text, p_duplicate boolean)',
    'FUNCTION public.bf_crate_candidate_pool(p_user uuid, p_key text)');
  definition:=replace(definition,
    'RETURNS TABLE(catalog_id uuid, card_id uuid, rarity text, weight integer)',
    'RETURNS TABLE(catalog_id uuid, card_id uuid, rarity text, weight integer, duplicate boolean)');
  definition:=replace(definition,'end weight','end weight,false duplicate');
  definition:=replace(definition,'],0) end'||chr(10)||'   from public.cards c',
    '],0) end,true'||chr(10)||'   from public.cards c');
  definition:=replace(definition,'where not p_duplicate and p_key','where p_key');
  definition:=replace(definition,'where p_duplicate','where true');
  if position('p_duplicate' in definition)>0 or position('end,true' in definition)=0 then
    raise exception 'Could not derive the shared candidate pool safely';
  end if;
  execute definition;
  grant_definition:=pg_get_functiondef('public.bf_grant_crate_cards(uuid,text)'::regprocedure);
  if position(old_choices in grant_definition)>0 then
    grant_definition:=replace(grant_definition,old_choices,
      'select c.* from public.bf_crate_candidate_pool(p_user,p_key)c');
    execute grant_definition;
  elsif position('public.bf_crate_candidate_pool(p_user,p_key)' in grant_definition)=0 then
    raise exception 'Unexpected crate grant definition; no changes applied';
  end if;
end $$;
revoke all on function public.bf_crate_candidate_pool(uuid,text) from public,anon,authenticated;

-- Count and page consume the same filtered catalog. Do not repeat the full join.
-- Retain the public RPC contract and arbitrary numbered page navigation.
do $$
declare definition text;
begin
  definition:=pg_get_functiondef(
    'public.bf_admin_catalog_filtered_sorted(text,text,integer,boolean,text,text,text)'::regprocedure
  );
  if position('filtered as not materialized(' in definition)>0 then
    definition:=replace(definition,'filtered as not materialized(','filtered as materialized(');
    execute definition;
  elsif position('filtered as materialized(' in definition)=0 then
    raise exception 'Unexpected admin catalog definition; no changes applied';
  end if;
end $$;

notify pgrst,'reload schema';
commit;
