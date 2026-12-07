begin;
set local lock_timeout='5s';

-- Keep the server payout and the level-reward preview on the same capped value.
create or replace function public.bf_account_level_coin_amount(p_level integer)
returns bigint
language sql immutable strict
set search_path=pg_catalog
as $$
  select least(5000::bigint,(greatest(p_level::bigint,1)-1)*100);
$$;

revoke all on function public.bf_account_level_coin_amount(integer)
  from public,anon,authenticated;

notify pgrst,'reload schema';
commit;
