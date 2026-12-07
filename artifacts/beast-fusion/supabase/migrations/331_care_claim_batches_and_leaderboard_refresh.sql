begin;

-- Pet levels and XP are uncapped and stored as bigint; widen the public
-- leaderboard snapshot to match before refreshing it.
alter table public.bf_care_pet_leaderboard_snapshot
  alter column level type bigint,
  alter column xp type bigint;

create or replace function public.bf_care_pet_leaderboard_refresh() returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  now_at timestamptz:=clock_timestamp();
  last_refresh timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended('bf_care_pet_leaderboard_refresh',0));
  select refreshed_at into last_refresh
  from public.bf_care_pet_leaderboard_state
  where singleton=true
  for update;
  if last_refresh is not null and last_refresh>now_at-interval '24 hours' then
    return false;
  end if;

  -- Supabase's safe-update protection requires a qualified delete. The table
  -- only stores ranks 1–100, so this removes the complete prior snapshot.
  delete from public.bf_care_pet_leaderboard_snapshot
  where rank between 1 and 100;

  with top_players as (
    select
      cp.user_id,
      c.id as card_id,
      coalesce(nullif(p.username,''),'Player') as username,
      coalesce(nullif(cp.nickname,''),nullif(c.shared_name,''),c.name) as pet_name,
      coalesce(nullif(c.shared_name,''),c.name) as species_name,
      cp.level,
      cp.xp,
      c.power,
      c.rarity::text as rarity,
      c.element::text as element,
      lower(coalesce(p.username,'')) as username_sort,
      coalesce(nullif(cp.nickname,''),nullif(c.shared_name,''),c.name) as pet_name_sort
    from public.bf_companions cp
    join public.cards c on c.id=cp.card_id and c.owner_id=cp.user_id and c.copies>0
    join public.profiles p on p.id=cp.user_id
    where cp.level>1 or cp.xp>0
    order by
      cp.level desc,
      cp.xp desc,
      c.power desc,
      lower(coalesce(p.username,'')),
      coalesce(nullif(cp.nickname,''),nullif(c.shared_name,''),c.name),
      c.id
    limit 100
  ),
  ranked as (
    select
      row_number() over(
        order by level desc,xp desc,power desc,username_sort,pet_name_sort,card_id
      )::smallint as rank,
      user_id,card_id,username,pet_name,species_name,level,xp,power,rarity,element
    from top_players
  )
  insert into public.bf_care_pet_leaderboard_snapshot(
    rank,user_id,card_id,username,pet_name,species_name,level,xp,power,rarity,element
  )
  select rank,user_id,card_id,username,pet_name,species_name,level,xp,power,rarity,element
  from ranked
  order by rank;

  update public.bf_care_pet_leaderboard_state
  set refreshed_at=now_at
  where singleton=true;
  return true;
end $$;

revoke all on function public.bf_care_pet_leaderboard_refresh() from public,anon,authenticated;
grant execute on function public.bf_care_pet_leaderboard_refresh() to service_role;

-- Keep older clients from trying to settle an unbounded number of pet levels
-- in one database transaction. The current client continues in small steps.
do $cap_claim_batch$
declare
  definition text;
  old_clause text:='if not more_ready or not claim_all then exit; end if;';
begin
  definition:=pg_get_functiondef('public.bf_care_claim_levels(text,jsonb)'::regprocedure);
  if strpos(definition,old_clause)=0 then
    raise exception 'Care level claim loop changed; review the current function before applying this migration';
  end if;
  definition:=replace(
    definition,
    old_clause,
    'if not more_ready or not claim_all or claimed>=5 then exit; end if;'
  );
  execute definition;
end
$cap_claim_batch$;

-- Repair the stale public snapshot immediately.
select public.bf_care_pet_leaderboard_refresh();

notify pgrst,'reload schema';
commit;
