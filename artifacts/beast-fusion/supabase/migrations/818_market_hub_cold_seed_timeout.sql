begin;

create or replace function public.bf_market_seed_period(p_period timestamptz)
returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  featured_count integer;
begin
  select count(*) into featured_count
  from public.bf_market_featured
  where period_start=p_period;
  if featured_count=6 then return; end if;

  perform pg_advisory_xact_lock(hashtextextended(
    'bf-market-hour:' || to_char(p_period at time zone 'UTC','YYYY-MM-DD"T"HH24'), 0
  ));

  -- A concurrent request may have completed the seed while this one waited.
  select count(*) into featured_count
  from public.bf_market_featured
  where period_start=p_period;
  if featured_count=6 then return; end if;

  with tiers(rarity) as (
    values
      ('common'::text),('uncommon'::text),('rare'::text),
      ('epic'::text),('legendary'::text),('mythical'::text)
  ),
  candidates as materialized (
    select animal.id,animal.rarity
    from public.bf_crate_animal_pool animal
    where animal.rarity in ('common','uncommon','rare','epic','legendary','mythical')
  ),
  ranked as (
    select candidates.id,candidates.rarity,
      row_number() over (partition by candidates.rarity order by random()) as pick_rank
    from candidates
  )
  insert into public.bf_market_featured(period_start,rarity,catalog_id)
  select p_period,tiers.rarity,ranked.id
  from tiers
  left join ranked on ranked.rarity=tiers.rarity and ranked.pick_rank=1
  on conflict (period_start,rarity) do nothing;
end
$$;

create or replace function public.bf_market_seed_variant_period(p_period timestamptz)
returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  candidate_id uuid;
  effective_stats jsonb;
  selected_variant uuid;
begin
  if exists(
    select 1 from public.bf_market_featured_variant
    where period_start=p_period
  ) then
    return;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    'bf-market-hour:' || to_char(p_period at time zone 'UTC','YYYY-MM-DD"T"HH24'), 0
  ));

  -- Avoid repeating candidate validation after another request seeds the hour.
  if exists(
    select 1 from public.bf_market_featured_variant
    where period_start=p_period
  ) then
    return;
  end if;

  -- Randomize candidates first and stop at the first valid card. The first
  -- valid item in a uniformly random permutation is uniform across all valid
  -- items, without computing effective stats for the entire catalog.
  for candidate_id in
    select variant.id
    from public.bf_card_variants variant
    where variant.active
      and not variant.exclusive
      and not variant.ranked_prize
      and variant.raid_event_id is null
      and variant.room_raid_template_id is null
      and exists(
        select 1 from public.bf_crate_variant_pool pool
        where pool.id=variant.id
      )
    order by gen_random_uuid()
  loop
    effective_stats:=public.bf_variant_effective_stats(candidate_id);
    if public.bf_variant_stats_valid(effective_stats) then
      selected_variant:=candidate_id;
      exit;
    end if;
  end loop;

  insert into public.bf_market_featured_variant(period_start,variant_id)
  values(p_period,selected_variant)
  on conflict(period_start) do nothing;
end
$$;

commit;
