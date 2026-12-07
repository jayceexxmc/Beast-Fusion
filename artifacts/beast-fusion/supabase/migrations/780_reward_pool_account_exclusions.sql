-- Established collections must not cause an ownership-index probe per animal.
-- Preserve both the Auth-context filters in the view and p_user-specific rules.
begin;
do $$
declare definition text:=pg_get_functiondef('public.bf_random_reward_animal_pool(uuid)'::regprocedure);
begin
  if position('bf_crate_animal_pool' in definition)=0
    or position('bf_custom_reward_preferences' in definition)=0
    or position('bf_card_grades' in definition)=0 then
    raise exception 'Unexpected reward eligibility definition; no changes applied';
  end if;
end $$;

create or replace function public.bf_random_reward_animal_pool(p_user uuid)
returns setof public.bf_crate_animal_pool
language sql stable security definer
set search_path=public,pg_temp
as $$
  with preferences as materialized (
    select exists(
      select 1 from public.bf_custom_reward_preferences p
      where p.user_id=p_user and p.exclude_public_custom_cards
    ) exclude_custom
  ), graded as materialized (
    select c.source_catalog_id
    from public.cards c
    join public.bf_card_grades g on g.card_id=c.id and g.owner_id=c.owner_id
    where c.owner_id=p_user
  )
  select pool.*
  from public.bf_crate_animal_pool pool
  cross join preferences
  left join public.bf_custom_public_card_details custom on custom.catalog_id=pool.id
  where (not preferences.exclude_custom or custom.catalog_id is null)
    and not exists(select 1 from graded where graded.source_catalog_id=pool.id)
$$;

-- The offer needs new and duplicate counts together. Do not rebuild the same
-- eligible catalog separately for the two counts on every nested config call.
do $$
declare
  definition text:=pg_get_functiondef('public.bf_crate_config_before_ranked(text)'::regprocedure);
  old_query text:=$old$with new_candidates as materialized (
    select rarity,weight
    from public.bf_crate_candidates(auth.uid(),p_key,false)
  ), duplicate_candidates as materialized (
    select a.rarity,a.weight,c.copies
    from public.bf_crate_candidates(auth.uid(),p_key,true) a
    join public.cards c on c.id=a.card_id
  )$old$;
  new_query text:=$new$with all_candidates as materialized (
    select * from public.bf_crate_candidate_pool(auth.uid(),p_key)
  ), new_candidates as materialized (
    select rarity,weight from all_candidates where not duplicate
  ), duplicate_candidates as materialized (
    select a.rarity,a.weight,c.copies from all_candidates a
    join public.cards c on c.id=a.card_id where a.duplicate
  )$new$;
begin
  if position(old_query in definition)>0 then
    execute replace(definition,old_query,new_query);
  elsif position(new_query in definition)=0 then
    raise exception 'Unexpected pack offer definition; no changes applied';
  end if;
end $$;

-- Bonus-copy odds are static pack settings. Computing the complete personalized
-- offer after awarding the cards needlessly repeats all catalog/ownership scans.
do $$
declare
  definition text:=pg_get_functiondef('public.bf_crate_bonus_copy()'::regprocedure);
  old_query text:='cfg:=public.bf_crate_config(new.crate_key);';
  new_query text:=$new$select jsonb_build_object('bonus_copy_chance',
    case when key in ('cosmetic','variant_pack') then 0 else bonus_copy_chance end)
  into cfg from public.bf_crate_types where key=new.crate_key;
  if not found then raise exception 'Unknown crate'; end if;$new$;
begin
  if position(old_query in definition)>0 then
    execute replace(definition,old_query,new_query);
  elsif position(new_query in definition)=0 then
    raise exception 'Unexpected pack bonus-copy definition; no changes applied';
  end if;
end $$;

notify pgrst,'reload schema';
commit;
