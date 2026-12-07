begin;
set local lock_timeout='5s';

-- The illustrated pool returns full animal-catalog rows, while the public
-- crate pool is a narrower view. Project the crate-pool columns explicitly
-- so downstream reward functions can safely consume this set-returning RPC.
-- The random reward pool also became narrower, so join it back to the catalog
-- here to preserve the illustrated pool's established full-row contract.
create or replace function public.bf_illustrated_reward_pool(p_user uuid)
returns setof public.bf_animal_catalog
language sql
stable
security definer
set search_path=public,pg_temp
as $function$
 select catalog.*
 from public.bf_random_reward_animal_pool(p_user) pool
 join public.bf_animal_catalog catalog on catalog.id=pool.id
 join public.bf_shared_defaults art
  on art.identity='animal:'||pool.id::text
  and nullif(trim(art.image_path),'') is not null
 where p_user is not null
  and (
   not exists(select 1 from public.cards owned where owned.owner_id=p_user and owned.source_catalog_id=pool.id)
   or exists(select 1 from public.cards owned
    where owned.owner_id=p_user and owned.source_catalog_id=pool.id and owned.copies<99)
  )
$function$;

revoke all on function public.bf_illustrated_reward_pool(uuid)
 from public,anon,authenticated;

create or replace function public.bf_completion_animal_pool(p_user uuid)
returns setof public.bf_crate_animal_pool
language sql
stable
security definer
set search_path=public,pg_temp
as $function$
 select
  illustrated.id,
  illustrated.name,
  illustrated.element,
  illustrated.power,
  illustrated.rarity,
  illustrated.species,
  illustrated.art_seed,
  illustrated.scientific_name,
  illustrated.source_url
 from public.bf_illustrated_reward_pool(p_user) illustrated
$function$;

revoke all on function public.bf_completion_animal_pool(uuid)
 from public,anon,authenticated;

commit;
