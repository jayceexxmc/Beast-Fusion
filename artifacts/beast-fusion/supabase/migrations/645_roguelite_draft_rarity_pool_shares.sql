begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

create or replace function public.bf_roguelite_draft_rarity_shares(p_run uuid default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid:=auth.uid();
  result jsonb;
begin
  if uid is null then
    raise exception 'Sign in to view Draft Pack rarity odds.';
  end if;
  if p_run is not null and not exists(
    select 1 from public.bf_complex_roguelite_runs
    where id=p_run and user_id=uid
  ) then
    raise exception 'That Roguelite run is unavailable.';
  end if;

  with run_cards as (
    select coalesce((
      select r.obtained_card_ids
      from public.bf_complex_roguelite_runs r
      where r.id=p_run and r.user_id=uid
    ),'{}'::uuid[]) as card_ids
  ),
  eligible as materialized (
    select a.id,a.rarity
    from public.bf_active_animal_catalog a
    join public.bf_animal_catalog catalog on catalog.id=a.id
    join public.bf_complex_ability_catalog ability on ability.id=catalog.complex_ability_id
    join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
    join storage.objects art on art.bucket_id='catalog-art' and art.name=sd.image_path
    cross join run_cards rc
    where catalog.complex_ability_id is not null
      and not ability.fakimal_only
      and a.rarity in ('common','uncommon','rare','epic','legendary','mythical')
      and nullif(btrim(sd.image_path),'') is not null
      and not coalesce(sd.exclusive,false)
      and (
        p_run is null
        or not exists(
          select 1
          from unnest(rc.card_ids) prior(card_id)
          join public.cards owned on owned.id=prior.card_id
          where owned.source_catalog_id=a.id
        )
      )
  ),
  counts as (
    select rarity,count(*)::integer as card_count
    from eligible
    group by rarity
  ),
  totals as (
    select coalesce(sum(card_count),0)::integer as total_cards
    from counts
  )
  select jsonb_build_object(
    'total_cards',totals.total_cards,
    'shares',coalesce(jsonb_agg(jsonb_build_object(
      'rarity',rarities.rarity,
      'count',coalesce(counts.card_count,0),
      'percentage',case when totals.total_cards>0
        then round(100.0*coalesce(counts.card_count,0)/totals.total_cards,1)
        else 0 end
    ) order by rarities.position),'[]'::jsonb)
  )
  into result
  from (values
    ('common',1),
    ('uncommon',2),
    ('rare',3),
    ('epic',4),
    ('legendary',5),
    ('mythical',6)
  ) as rarities(rarity,position)
  left join counts on counts.rarity=rarities.rarity
  cross join totals
  group by totals.total_cards;

  return result;
end
$function$;

revoke all on function public.bf_roguelite_draft_rarity_shares(uuid) from public,anon;
grant execute on function public.bf_roguelite_draft_rarity_shares(uuid) to authenticated;

notify pgrst,'reload schema';
commit;
