begin;

create or replace function public.bf_is_double_reward_weekend(
  p_at timestamptz default clock_timestamp()
)
returns boolean
language sql
stable
set search_path = pg_catalog, pg_temp
as $$
  select
    extract(isodow from local_time) in (6, 7)
    or (
      extract(isodow from local_time) = 5
      and local_time::time >= time '15:00'
    )
  from (select p_at at time zone 'America/New_York' as local_time) timestamp_value
$$;

notify pgrst, 'reload schema';
commit;
