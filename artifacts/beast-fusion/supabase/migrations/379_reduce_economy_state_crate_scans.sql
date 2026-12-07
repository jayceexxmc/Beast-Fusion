begin;
set local lock_timeout = '5s';

-- The economy snapshot includes each crate's personalized availability and
-- odds. Build those aggregates from one candidate scan per pool instead of
-- rescanning the same candidates for counts, capacity, and rarity odds.
create or replace function public.bf_crate_config_before_ranked(p_key text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $function$
declare
  k public.bf_crate_types;
  r public.bf_economy_rules;
  n integer;
  unowned integer;
  owned integer;
  capacity integer;
  odds jsonb;
  new_odds jsonb;
  duplicate_odds jsonb;
  ready boolean;
  dup integer;
begin
  perform pg_advisory_xact_lock_shared(hashtextextended('bf-catalog-presentation',0));
  select * into k from public.bf_crate_types where key=p_key;
  if not found then raise exception 'Unknown crate'; end if;
  select * into r from public.bf_economy_rules;

  with pool_rarity_counts as materialized (
    select rarity,count(*)::bigint amount
    from public.bf_crate_animal_pool
    where k.element is null or element=k.element
    group by rarity
  ), pool_total as (
    select coalesce(sum(amount),0)::integer total from pool_rarity_counts
  )
  select pool_total.total,
    jsonb_agg(jsonb_build_object(
      'rarity',x.t,
      'percentage',case when k.rarity_weights is null
        then 100.0*coalesce(pool_rarity_counts.amount,0)/greatest(pool_total.total,1)
        else coalesce(k.rarity_weights[x.i],0)/100.0
      end
    ) order by case x.i when 5 then 6 when 6 then 5 else x.i end)
  into n,odds
  from unnest(array['common','uncommon','rare','epic','mythical','legendary']) with ordinality x(t,i)
  left join pool_rarity_counts on pool_rarity_counts.rarity=x.t
  cross join pool_total
  group by pool_total.total;

  ready:=case when p_key='fusion' then false else n>0 end;
  dup:=case p_key when 'enchanted' then 20 when 'mythic' then 10 when 'fusion' then 100 else 30 end;

  with new_candidates as materialized (
    select rarity,weight
    from public.bf_crate_candidates(auth.uid(),p_key,false)
  ), duplicate_candidates as materialized (
    select a.rarity,a.weight,c.copies
    from public.bf_crate_candidates(auth.uid(),p_key,true) a
    join public.cards c on c.id=a.card_id
  ), new_rarity as materialized (
    select rarity,sum(weight)::bigint weight from new_candidates group by rarity
  ), duplicate_rarity as materialized (
    select rarity,sum(weight)::bigint weight from duplicate_candidates group by rarity
  )
  select
    (select count(*)::integer from new_candidates),
    (select count(*)::integer from duplicate_candidates),
    (select coalesce(sum(99-copies),0)::integer from duplicate_candidates),
    (select coalesce(jsonb_agg(jsonb_build_object(
      'rarity',rarity,'percentage',100.0*weight/nullif((select sum(weight) from new_rarity),0)
    ) order by array_position(array['common','uncommon','rare','epic','mythical','legendary'],rarity)),'[]'::jsonb) from new_rarity),
    (select coalesce(jsonb_agg(jsonb_build_object(
      'rarity',rarity,'percentage',100.0*weight/nullif((select sum(weight) from duplicate_rarity),0)
    ) order by array_position(array['common','uncommon','rare','epic','mythical','legendary'],rarity)),'[]'::jsonb) from duplicate_rarity)
  into unowned,owned,capacity,new_odds,duplicate_odds;

  ready:=case when p_key='fusion' then capacity>=5 else unowned>0 end;
  return jsonb_build_object(
    'key',k.key,'name',k.name,'element',k.element,
    'cost',coalesce(k.fixed_cost,ceil(r.crate_cost*k.cost_multiplier)::integer),
    'card_count',case when p_key='fusion' then 5 else 3 end,
    'catalog_size',case when p_key='fusion' then owned else n end,
    'odds',case when p_key='fusion' then duplicate_odds else odds end,
    'new_rarity_odds',new_odds,
    'duplicate_rarity_odds',duplicate_odds,
    'unowned_count',unowned,
    'owned_duplicate_count',owned,
    'duplicate_capacity',capacity,
    'available',ready,
    'unavailable_reason',case when ready then null when p_key='fusion' then
      'You need eligible owned animals with room for five additional copies (99-copy limit).'
      else 'No unowned eligible animals remain for this crate. Try a Fusion Crate or another element.' end,
    'guaranteed_new_cards',case when p_key='fusion' then 0 else 1 end,
    'guaranteed_duplicate_cards',case when p_key='fusion' then 5 else 0 end,
    'duplicate_chance',dup,'new_card_chance',100-dup,
    'draw_rule',case when p_key='fusion' then
      'Five extra copies of owned animals; no new species. Repeat selections are allowed. Each eligible owned card is equally likely.'
      else 'Card 1 is guaranteed new. Cards 2 and 3 each roll the displayed duplicate/new chance independently. A new card becomes eligible for subsequent duplicate draws. If the unowned pool is exhausted, new rolls become duplicates. Rarity weights are normalized over the eligible pool at each draw; zero-weight rarities are excluded.' end,
    'bonus_copy_chance',case when p_key='fusion' then 0 else 5 end,
    'fusion_cell_chance',5
  );
end
$function$;

-- Reuse the duplicate capacity already calculated by the base crate config.
-- Fusion-only crates keep their separate fusion-candidate calculation.
create or replace function public.bf_crate_config_before_dual_art_356(p_key text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $function$
declare
  cfg jsonb;
  c public.bf_crate_types;
  uid uuid := auth.uid();
  unowned integer;
  capacity integer;
  total_capacity integer;
  eligible_fusions integer;
  ready boolean;
  starter_only boolean;
  fusion_only boolean;
begin
  cfg := public.bf_crate_config_before_admin_catalog(p_key);
  select * into c from public.bf_crate_types where key = p_key;
  if not found then raise exception 'Unknown crate'; end if;
  fusion_only := c.fusion_only;

  if fusion_only then
    select count(*)::integer into unowned
      from public.bf_crate_fusion_candidates(uid, p_key, false);
    select coalesce(sum(99 - k.copies), 0)::integer into capacity
      from public.bf_crate_fusion_candidates(uid, p_key, true) a
      join public.cards k on k.id = a.card_id;
    select count(*)::integer into eligible_fusions
      from public.bf_discoveries d
      left join public.bf_shared_defaults art on art.identity = d.identity
      where d.kind = 'fusion'
        and not public.bf_catalog_retired(d.identity)
        and (c.rarity_weights is null
          or coalesce(c.rarity_weights[array_position(array['common','uncommon','rare','epic','mythical','legendary'], d.rarity)], 0) > 0)
        and (
          not (select art_only from public.bf_catalog_presentation where singleton)
          or nullif(trim(art.image_path), '') is not null
        );
  else
    unowned := coalesce((cfg->>'unowned_count')::integer, 0);
    capacity := coalesce((cfg->>'duplicate_capacity')::integer, 0);
    eligible_fusions := 0;
  end if;

  total_capacity := unowned + capacity;
  starter_only := p_key='fusion' and not exists (
    select 1
    from public.cards owned
    where owned.owner_id=uid
      and owned.category='Animal'
      and not exists (
        select 1 from public.bf_starter_species starter
        where starter.identity=owned.discovery_identity
      )
  );

  ready :=
    unowned >= c.guaranteed_new_cards
    and capacity >= c.guaranteed_duplicate_cards
    and total_capacity >= c.card_count
    and not starter_only;

  cfg := cfg || jsonb_build_object(
    'name', c.name,
    'key', c.key,
    'fusion_only', fusion_only,
    'catalog_size', case when fusion_only then eligible_fusions else coalesce((cfg->>'catalog_size')::integer, 0) end,
    'unowned_count', unowned,
    'cost', coalesce(
      c.fixed_cost,
      ceil((select crate_cost from public.bf_economy_rules) * c.cost_multiplier)::integer
    ),
    'element', c.element,
    'card_count', c.card_count,
    'guaranteed_new_cards', c.guaranteed_new_cards,
    'guaranteed_duplicate_cards', c.guaranteed_duplicate_cards,
    'duplicate_chance', c.duplicate_chance,
    'new_card_chance', 100 - c.duplicate_chance,
    'bonus_copy_chance', c.bonus_copy_chance,
    'food_min', c.food_min,
    'food_max', c.food_max,
    'fusion_cell_chance', c.fusion_cell_chance,
    'coins_min', c.coins_min,
    'coins_max', c.coins_max,
    'image_path', c.image_path,
    'bonus_drops', coalesce(c.bonus_drops, '[]'::jsonb),
    'enabled', c.enabled,
    'available', c.enabled and ready and (fusion_only or coalesce((cfg->>'available')::boolean, false)),
    'unavailable_reason', case
      when not c.enabled then 'This crate is not available right now.'
      when starter_only then 'Collect at least one non-starter animal to unlock the Duplicates Only Crate.'
      when total_capacity < c.card_count then 'There are not enough eligible cards or copies to fill this crate.'
      when unowned < c.guaranteed_new_cards then 'There are not enough new eligible cards available to fill this crate.'
      when capacity < c.guaranteed_duplicate_cards then 'There are not enough eligible copies available to fill this crate.'
      when not fusion_only and not coalesce((cfg->>'available')::boolean, false) then cfg->>'unavailable_reason'
      else null
    end,
    'draw_rule', case
      when fusion_only then 'Draws from the Bestiary Fusion Registry. Crate-pulled fusions are available only in the Fusion Crate.'
      when c.key='fusion' then 'All cards are guaranteed extra copies; no new species are awarded.'
      else c.guaranteed_new_cards || ' guaranteed new card(s), '
        || c.guaranteed_duplicate_cards || ' guaranteed duplicate(s); remaining cards each roll '
        || c.duplicate_chance || '% duplicate / ' || (100-c.duplicate_chance)
        || '% new. If new cards run out, remaining draws may be duplicates.'
    end
  );
  return cfg;
end
$function$;

notify pgrst, 'reload schema';
commit;
