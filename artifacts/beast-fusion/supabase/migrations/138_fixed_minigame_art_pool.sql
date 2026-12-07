begin;

-- Pin a representative, deterministic sample of published Bestiary artwork.
-- This keeps each new YouKnow/Blackjack session on the same image URLs instead
-- of choosing a fresh random set of 120 images for every game.
create table public.bf_minigame_art_pool (
  animal_id uuid primary key,
  slot smallint not null unique check (slot between 1 and 80)
);
alter table public.bf_minigame_art_pool enable row level security;
revoke all on public.bf_minigame_art_pool from public, anon, authenticated;

with eligible as (
  select a.id, md5(a.id::text) as stable_order
  from public.bf_active_animal_catalog a
  join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
  where nullif(trim(s.image_path),'') is not null
),
chosen as (
  select id, stable_order
  from eligible
  order by stable_order, id
  limit 80
)
insert into public.bf_minigame_art_pool(animal_id, slot)
select id, row_number() over (order by stable_order, id)::smallint
from chosen;

do $$
begin
  if (select count(*) from public.bf_minigame_art_pool) <> 80 then
    raise exception 'The minigame art pool requires 80 active Bestiary entries with published shared art';
  end if;
end
$$;

create or replace function public.bf_mini_animals()
returns jsonb
language sql security definer set search_path=public,pg_temp as $$
  with fixed_pool as materialized (
    select p.slot as pool_order, a.id as animal_id, a.name, a.element, a.art_seed,
      s.name as shared_name, s.image_path
    from public.bf_minigame_art_pool p
    join public.bf_active_animal_catalog a on a.id=p.animal_id
    join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
    where nullif(trim(s.image_path),'') is not null
  ),
  remaining as (
    select greatest(0,80-count(*))::integer as needed from fixed_pool
  ),
  replacements as (
    select (80+row_number() over (order by md5(a.id::text),a.id))::smallint as pool_order,
      a.id as animal_id, a.name, a.element, a.art_seed, s.name as shared_name, s.image_path
    from public.bf_active_animal_catalog a
    join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
    cross join remaining r
    where r.needed>0
      and nullif(trim(s.image_path),'') is not null
      and not exists (
        select 1 from public.bf_minigame_art_pool p where p.animal_id=a.id
      )
    order by md5(a.id::text),a.id
    limit (select needed from remaining)
  ),
  pool as (
    select pool_order, name, element, art_seed, shared_name, image_path from fixed_pool
    union all
    select pool_order, name, element, art_seed, shared_name, image_path from replacements
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'name',coalesce(pool.shared_name,pool.name),
    'element',pool.element,
    'art_seed',pool.art_seed,
    'shared_image_path',pool.image_path
  ) order by pool.pool_order), '[]'::jsonb)
  from pool
$$;

revoke all on function public.bf_mini_animals() from public, anon, authenticated;
grant execute on function public.bf_mini_animals() to service_role;

notify pgrst, 'reload schema';
commit;
