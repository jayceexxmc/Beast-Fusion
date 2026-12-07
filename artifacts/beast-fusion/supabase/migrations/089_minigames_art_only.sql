begin;

-- Keep the minigame illustration pool aligned with the Bestiary's global
-- published-art visibility setting. Private player uploads do not qualify.
create or replace function public.bf_mini_animals()
returns jsonb language sql security definer set search_path=public,pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'name',coalesce(pool.shared_name,pool.name),
    'element',pool.element,
    'art_seed',pool.art_seed,
    'shared_image_path',pool.image_path
  )), '[]'::jsonb)
  from (
    select a.name,a.element,a.art_seed,s.name as shared_name,s.image_path
    from public.bf_active_animal_catalog a
    left join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
    where not (select art_only from public.bf_catalog_presentation where singleton)
       or nullif(trim(s.image_path),'') is not null
    order by random()
    limit 120
  ) pool
$$;

-- Preserve the existing service-only boundary on the artwork source.
revoke all on function public.bf_mini_animals() from public,anon,authenticated;
grant execute on function public.bf_mini_animals() to service_role;

notify pgrst,'reload schema';
commit;
