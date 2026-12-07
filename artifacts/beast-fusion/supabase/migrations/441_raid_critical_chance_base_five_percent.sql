create or replace function public.bf_solo_raid_critical_chance(p_luck_points bigint)
returns double precision
language sql immutable
set search_path=public,pg_temp as $$
  select least(
    1.0::double precision,
    0.05::double precision
      + greatest(0::bigint,coalesce(p_luck_points,0))::double precision * 0.0001::double precision
  )
$$;

notify pgrst,'reload schema';
