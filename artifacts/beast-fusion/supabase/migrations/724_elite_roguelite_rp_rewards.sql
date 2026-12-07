begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

-- Elite bots are tier 5. Give them a small RP-only reward chance while
-- preserving the stronger RP-only odds for easier opponents and none for Bosses.
create or replace function public.bf_roguelite_rp_only_chance(p_tier integer)
returns double precision
language sql immutable parallel safe
set search_path=public,pg_temp
as $$
  select case p_tier
    when 1 then 0.70::double precision
    when 2 then 0.50::double precision
    when 3 then 0.25::double precision
    when 4 then 0.10::double precision
    when 5 then 0.05::double precision
    else 0::double precision
  end
$$;

revoke all on function public.bf_roguelite_rp_only_chance(integer) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
