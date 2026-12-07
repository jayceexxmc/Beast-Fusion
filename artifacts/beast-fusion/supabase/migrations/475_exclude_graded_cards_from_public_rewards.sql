begin;
set local lock_timeout='5s';

-- A BFA grade belongs to a particular owner's physical copy. Keep that
-- catalog card out of that owner's public reward pools, without excluding it
-- for other players.
create or replace view public.bf_crate_animal_pool as
select
  a.id,
  a.name,
  a.element,
  a.power,
  a.rarity,
  a.species,
  a.art_seed,
  a.scientific_name,
  a.source_url
from public.bf_active_animal_catalog a
where not coalesce((
    select d.exclusive
    from public.bf_shared_defaults d
    where d.identity='animal:'||a.id::text
  ),false)
  and (
    not (select p.art_only from public.bf_catalog_presentation p where p.singleton)
    or exists (
      select 1 from public.bf_shared_defaults d
      where d.identity='animal:'||a.id::text
        and nullif(trim(d.image_path),'') is not null
    )
  )
  and not exists (
    select 1
    from public.cards graded_card
    join public.bf_card_grades grade_copy
      on grade_copy.card_id=graded_card.id
     and grade_copy.owner_id=graded_card.owner_id
    where graded_card.owner_id=coalesce(
        auth.uid(),
        nullif(current_setting('bf.reward_user_id',true),'')::uuid
      )
      and graded_card.source_catalog_id=a.id
  )
union all
select
  a.id,
  a.name,
  a.element,
  a.power,
  a.rarity,
  a.species,
  a.art_seed,
  a.scientific_name,
  a.source_url
from public.bf_animal_catalog a
join public.bf_custom_public_card_details custom on custom.catalog_id=a.id
join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
where not coalesce(d.retired,false)
  and not coalesce(d.exclusive,false)
  and (
    not (select p.art_only from public.bf_catalog_presentation p where p.singleton)
    or nullif(trim(d.image_path),'') is not null
  )
  and not coalesce((
    select preference.exclude_public_custom_cards
    from public.bf_custom_reward_preferences preference
    where preference.user_id=coalesce(
      auth.uid(),
      nullif(current_setting('bf.reward_user_id',true),'')::uuid
    )
  ),false)
  and not exists (
    select 1
    from public.cards graded_card
    join public.bf_card_grades grade_copy
      on grade_copy.card_id=graded_card.id
     and grade_copy.owner_id=graded_card.owner_id
    where graded_card.owner_id=coalesce(
        auth.uid(),
        nullif(current_setting('bf.reward_user_id',true),'')::uuid
      )
      and graded_card.source_catalog_id=a.id
  );
revoke all on public.bf_crate_animal_pool from public,anon,authenticated;

create or replace function public.bf_random_reward_animal_pool(p_user uuid)
returns setof public.bf_crate_animal_pool
language sql
stable
security definer
set search_path=public,pg_temp
as $function$
  select pool.*
  from public.bf_crate_animal_pool pool
  where (
      p_user is null
      or not exists (
        select 1
        from public.bf_custom_reward_preferences preference
        join public.bf_custom_public_card_details custom
          on custom.catalog_id=pool.id
        where preference.user_id=p_user
          and preference.exclude_public_custom_cards
      )
    )
    and (
      p_user is null
      or not exists (
        select 1
        from public.cards graded_card
        join public.bf_card_grades grade_copy
          on grade_copy.card_id=graded_card.id
         and grade_copy.owner_id=graded_card.owner_id
        where graded_card.owner_id=p_user
          and graded_card.source_catalog_id=pool.id
      )
    )
$function$;
revoke all on function public.bf_random_reward_animal_pool(uuid)
  from public,anon,authenticated;

do $patch_animal_crate_candidates$
declare
  definition text;
  exclusive_anchor text :=
    'and e.exclusive and e.eligible and e.id=any(k.exclusive_card_ids)';
  duplicate_anchor text :=
    'and c.owner_id=p_user and c.category=''Animal'' and c.copies<99 and not c.is_golden and not c.is_monochrome';
begin
  definition:=pg_get_functiondef(
    'public.bf_crate_candidates(uuid,text,boolean)'::regprocedure
  );

  if position('graded_exclusive_copy.card_id=graded_exclusive_card.id' in definition)=0 then
    if position(exclusive_anchor in definition)=0 then
      raise exception 'Unexpected exclusive animal reward filter; refusing to patch';
    end if;
    definition:=replace(
      definition,
      exclusive_anchor,
      exclusive_anchor||chr(10)||
        '      and (p_user is null or not exists ('||
        'select 1 from public.cards graded_exclusive_card '||
        'join public.bf_card_grades graded_exclusive_copy '||
        'on graded_exclusive_copy.card_id=graded_exclusive_card.id '||
        'and graded_exclusive_copy.owner_id=graded_exclusive_card.owner_id '||
        'where graded_exclusive_card.owner_id=p_user '||
        'and graded_exclusive_card.source_catalog_id=e.id))'
    );
  end if;

  if position('graded_duplicate_copy.card_id=c.id' in definition)=0 then
    if position(duplicate_anchor in definition)=0 then
      raise exception 'Unexpected animal duplicate reward filter; refusing to patch';
    end if;
    definition:=replace(
      definition,
      duplicate_anchor,
      duplicate_anchor||' and not exists ('||
        'select 1 from public.bf_card_grades graded_duplicate_copy '||
        'where graded_duplicate_copy.card_id=c.id '||
        'and graded_duplicate_copy.owner_id=c.owner_id)'
    );
  end if;

  execute definition;
end;
$patch_animal_crate_candidates$;

do $patch_fusion_crate_candidates$
declare
  definition text;
  duplicate_anchor text :=
    '    and not c.is_monochrome';
begin
  definition:=pg_get_functiondef(
    'public.bf_crate_fusion_candidates(uuid,text,boolean)'::regprocedure
  );

  if position('graded_fusion_copy.card_id=c.id' in definition)=0 then
    if position(duplicate_anchor in definition)=0 then
      raise exception 'Unexpected fusion duplicate reward filter; refusing to patch';
    end if;
    definition:=replace(
      definition,
      duplicate_anchor,
      duplicate_anchor||chr(10)||
        '    and not exists ('||chr(10)||
        '      select 1 from public.bf_card_grades graded_fusion_copy'||chr(10)||
        '      where graded_fusion_copy.card_id=c.id'||chr(10)||
        '        and graded_fusion_copy.owner_id=c.owner_id'||chr(10)||
        '    )'
    );
  end if;

  execute definition;
end;
$patch_fusion_crate_candidates$;

notify pgrst,'reload schema';
commit;
