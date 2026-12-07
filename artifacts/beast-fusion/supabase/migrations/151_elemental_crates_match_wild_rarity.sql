begin;

do $migration$
declare
  wild_weights integer[];
  rarity_tiers text[] := array['common','uncommon','rare','epic','mythical','legendary'];
  crate record;
  weights integer[];
  remainders numeric[];
  awarded boolean[];
  total_weight integer;
  allocated integer;
  remaining integer;
  best_tier integer;
  tier_index integer;
  exact_weight numeric;
  weight_sum integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('bf-catalog-presentation',0));

  select rarity_weights into wild_weights
  from public.bf_crate_types
  where key='wild'
  for update;

  if not found or cardinality(wild_weights)<>6 then
    raise exception 'Wild Crate must have six rarity weights before elemental crates can be updated';
  end if;

  select coalesce(sum(weight),0)::integer into weight_sum
  from unnest(wild_weights) as weights(weight);

  if weight_sum<>10000 then
    raise exception 'Wild Crate rarity weights must sum to 10000';
  end if;

  for crate in
    select key,element
    from public.bf_crate_types
    where key in ('air','earth','water')
    order by key
    for update
  loop
    if crate.element is null then
      raise exception 'Elemental crate % has no element configured',crate.key;
    end if;

    weights:=array[0,0,0,0,0,0]::integer[];
    remainders:=array[0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric]::numeric[];
    awarded:=array[false,false,false,false,false,false]::boolean[];
    total_weight:=0;
    allocated:=0;

    for tier_index in 1..6 loop
      if wild_weights[tier_index]>0 and exists(
        select 1 from public.bf_crate_animal_pool animal
        where animal.element=crate.element and animal.rarity=rarity_tiers[tier_index]
      ) then
        total_weight:=total_weight+wild_weights[tier_index];
      end if;
    end loop;

    if total_weight=0 then
      raise exception 'Elemental crate % has no eligible rarity shared with Wild Crate',crate.key;
    end if;

    for tier_index in 1..6 loop
      if wild_weights[tier_index]>0 and exists(
        select 1 from public.bf_crate_animal_pool animal
        where animal.element=crate.element and animal.rarity=rarity_tiers[tier_index]
      ) then
        exact_weight:=wild_weights[tier_index]::numeric*10000/total_weight;
        weights[tier_index]:=floor(exact_weight)::integer;
        remainders[tier_index]:=exact_weight-floor(exact_weight);
        allocated:=allocated+weights[tier_index];
      end if;
    end loop;

    remaining:=10000-allocated;
    while remaining>0 loop
      best_tier:=null;
      select candidate.tier into best_tier
      from generate_series(1,6) as candidate(tier)
      where remainders[candidate.tier]>0 and not awarded[candidate.tier]
      order by remainders[candidate.tier] desc,candidate.tier asc
      limit 1;

      if best_tier is null then
        raise exception 'Could not normalize Wild Crate odds for elemental crate %',crate.key;
      end if;

      weights[best_tier]:=weights[best_tier]+1;
      awarded[best_tier]:=true;
      remaining:=remaining-1;
    end loop;

    select coalesce(sum(weight),0)::integer into weight_sum
    from unnest(weights) as normalized(weight);
    if weight_sum<>10000 then
      raise exception 'Normalized rarity weights for % sum to %, not 10000',crate.key,weight_sum;
    end if;

    update public.bf_crate_types
    set rarity_weights=weights
    where key=crate.key;
  end loop;

  if (select count(*) from public.bf_crate_types where key in ('air','earth','water'))<>3 then
    raise exception 'Expected Air, Earth, and Water crate configuration rows';
  end if;
end
$migration$;

create or replace function public.bf_crate_draw(p_key text, p_count integer)
returns setof public.bf_animal_catalog
language plpgsql
security definer
set search_path=public,pg_temp
as $function$
declare
  c public.bf_crate_types;
  cfg jsonb;
  i integer;
  j integer;
  roll integer;
  threshold integer;
  t public.bf_animal_catalog;
  tiers text[]:=array['common','uncommon','rare','epic','mythical','legendary'];
begin
  cfg:=public.bf_crate_config(p_key);
  if not (cfg->>'available')::boolean then
    raise exception '%',cfg->>'unavailable_reason';
  end if;
  if p_count is null or p_count<>(cfg->>'card_count')::integer then
    raise exception 'Invalid crate card count';
  end if;

  select * into c from public.bf_crate_types where key=p_key;
  if c.rarity_weights is null then
    return query
      select * from public.bf_crate_animal_pool a
      where c.element is null or a.element=c.element
      order by gen_random_uuid()
      limit p_count;
  else
    for i in 1..p_count loop
      roll:=public.bf_random_int(10000);
      threshold:=0;
      for j in 1..6 loop
        threshold:=threshold+coalesce(c.rarity_weights[j],0);
        if roll<threshold then
          select * into t
          from public.bf_crate_animal_pool a
          where a.rarity=tiers[j]
            and (c.element is null or a.element=c.element)
          order by gen_random_uuid()
          limit 1;
          if not found then
            raise exception 'Selected rarity is unavailable for this crate element';
          end if;
          return next t;
          exit;
        end if;
      end loop;
    end loop;
  end if;
end
$function$;

do $verification$
declare
  crate record;
  weights integer[];
  tiers text[]:=array['common','uncommon','rare','epic','mythical','legendary'];
  i integer;
begin
  for crate in
    select key,element,rarity_weights
    from public.bf_crate_types
    where key in ('air','earth','water')
  loop
    if cardinality(crate.rarity_weights)<>6 then
      raise exception 'Elemental crate % does not have six rarity weights',crate.key;
    end if;
    select coalesce(sum(weight),0)::integer into i
    from unnest(crate.rarity_weights) as weights(weight);
    if i<>10000 then
      raise exception 'Elemental crate % rarity weights sum to %, not 10000',crate.key,i;
    end if;
    if exists(
      select 1
      from generate_series(1,6) as tier(index)
      where crate.rarity_weights[tier.index]>0
        and not exists(
          select 1 from public.bf_crate_animal_pool animal
          where animal.element=crate.element and animal.rarity=tiers[tier.index]
        )
    ) then
      raise exception 'Elemental crate % has odds for a missing same-element rarity',crate.key;
    end if;
  end loop;
end
$verification$;

commit;
