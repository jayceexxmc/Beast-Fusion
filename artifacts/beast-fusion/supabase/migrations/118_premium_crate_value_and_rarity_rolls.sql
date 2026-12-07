begin;

-- Rarity array order is common, uncommon, rare, epic, mythical, legendary.
-- Wild remains 100 coins. Elemental crates mirror its rates where the
-- element pool has that rarity; missing rates move to its highest rarity.
do $$
begin
  update public.bf_crate_types
  set rarity_weights = array[6250, 2000, 1000, 500, 200, 50]::integer[]
  where key = 'wild';
  if not found then raise exception 'Wild crate definition is missing'; end if;

  update public.bf_crate_types
  set rarity_weights = array[6250, 2000, 1000, 750, 0, 0]::integer[]
  where key = 'air';
  if not found then raise exception 'Air crate definition is missing'; end if;

  update public.bf_crate_types
  set rarity_weights = array[6250, 2000, 1000, 500, 200, 50]::integer[]
  where key = 'earth';
  if not found then raise exception 'Earth crate definition is missing'; end if;

  update public.bf_crate_types
  set rarity_weights = array[6250, 2000, 1000, 0, 0, 750]::integer[]
  where key = 'water';
  if not found then raise exception 'Water crate definition is missing'; end if;

  update public.bf_crate_types
  set rarity_weights = array[1000, 1500, 3500, 2500, 1000, 500]::integer[]
  where key = 'enchanted';
  if not found then raise exception 'Epic crate definition is missing'; end if;

  update public.bf_crate_types
  set rarity_weights = array[500, 500, 4700, 2500, 1200, 600]::integer[],
      card_count = 5
  where key = 'mythic';
  if not found then raise exception 'Mythic crate definition is missing'; end if;
end;
$$;

-- Configured weights represent rarity chances, not per-card multipliers.
-- Otherwise common species counts skew the real pull rates away from the
-- percentages shown to players. Keep all other crate types on their existing
-- per-card selection behavior.
create or replace function public.bf_grant_crate_cards(p_user uuid, p_key text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  cfg jsonb;
  i integer;
  is_duplicate boolean;
  total integer;
  roll integer;
  pick record;
  template public.bf_animal_catalog;
  owned public.cards;
  result jsonb := '[]'::jsonb;
  selected_rarity text;
  crate_weights integer[];
  use_rarity_chances boolean;
begin
  if p_user is distinct from auth.uid() then
    raise exception 'Not your collection';
  end if;

  cfg := public.bf_crate_config(p_key);
  if not (cfg->>'available')::boolean then
    raise exception '%', cfg->>'unavailable_reason';
  end if;

  select rarity_weights
  into crate_weights
  from public.bf_crate_types
  where key = p_key;

  use_rarity_chances :=
    p_key = any(array['wild', 'air', 'earth', 'water', 'enchanted', 'mythic']::text[])
    and crate_weights is not null;

  for i in 1..(cfg->>'card_count')::integer loop
    is_duplicate :=
      i <= (cfg->>'guaranteed_duplicate_cards')::integer
      or (
        i > (cfg->>'guaranteed_duplicate_cards')::integer
             + (cfg->>'guaranteed_new_cards')::integer
        and public.bf_random_int(100) < (cfg->>'duplicate_chance')::integer
      );

    if use_rarity_chances then
      -- Normalize over rarity groups with at least one eligible card. The
      -- chosen rarity is preserved if a new/duplicate pool lacks that tier;
      -- only that draw switches to the other eligible pool.
      with candidate_rarities as (
        select c.rarity
        from public.bf_crate_candidates(p_user, p_key, false) c
        union
        select c.rarity
        from public.bf_crate_candidates(p_user, p_key, true) c
      ),
      tier_weights as (
        select
          r.rarity,
          case r.rarity
            when 'common' then crate_weights[1]
            when 'uncommon' then crate_weights[2]
            when 'rare' then crate_weights[3]
            when 'epic' then crate_weights[4]
            when 'mythical' then crate_weights[5]
            when 'legendary' then crate_weights[6]
          end as rarity_weight
        from candidate_rarities r
      )
      select coalesce(sum(rarity_weight), 0)::integer
      into total
      from tier_weights
      where rarity_weight > 0;

      if coalesce(total, 0) = 0 then
        raise exception 'No eligible cards remain; no coins were spent';
      end if;

      roll := public.bf_random_int(total);

      with candidate_rarities as (
        select c.rarity
        from public.bf_crate_candidates(p_user, p_key, false) c
        union
        select c.rarity
        from public.bf_crate_candidates(p_user, p_key, true) c
      ),
      tier_weights as (
        select
          r.rarity,
          case r.rarity
            when 'common' then crate_weights[1]
            when 'uncommon' then crate_weights[2]
            when 'rare' then crate_weights[3]
            when 'epic' then crate_weights[4]
            when 'mythical' then crate_weights[5]
            when 'legendary' then crate_weights[6]
          end as rarity_weight
        from candidate_rarities r
      ),
      cumulative as (
        select
          rarity,
          sum(rarity_weight) over (
            order by case rarity
              when 'common' then 1
              when 'uncommon' then 2
              when 'rare' then 3
              when 'epic' then 4
              when 'mythical' then 5
              when 'legendary' then 6
            end
          ) as threshold
        from tier_weights
        where rarity_weight > 0
      )
      select rarity
      into selected_rarity
      from cumulative
      where threshold > roll
      order by threshold
      limit 1;

      select *
      into pick
      from public.bf_crate_candidates(p_user, p_key, is_duplicate) c
      where c.rarity = selected_rarity
      order by gen_random_uuid()
      limit 1;

      if not found then
        is_duplicate := not is_duplicate;
        select *
        into pick
        from public.bf_crate_candidates(p_user, p_key, is_duplicate) c
        where c.rarity = selected_rarity
        order by gen_random_uuid()
        limit 1;
      end if;
      if not found then
        raise exception 'No eligible cards remain; no coins were spent';
      end if;
    else
      select sum(weight)::integer
      into total
      from public.bf_crate_candidates(p_user, p_key, is_duplicate);

      if coalesce(total, 0) = 0 then
        is_duplicate := not is_duplicate;
        select sum(weight)::integer
        into total
        from public.bf_crate_candidates(p_user, p_key, is_duplicate);
      end if;
      if coalesce(total, 0) = 0 then
        raise exception 'No eligible cards remain; no coins were spent';
      end if;

      roll := public.bf_random_int(total);
      select *
      into pick
      from (
        select
          c.*,
          sum(weight) over (order by coalesce(card_id, catalog_id)) as threshold
        from public.bf_crate_candidates(p_user, p_key, is_duplicate) c
      ) x
      where threshold > roll
      order by threshold
      limit 1;
    end if;

    if is_duplicate then
      select *
      into owned
      from public.cards
      where id = pick.card_id
        and owner_id = p_user
      for update;
      if owned.copies >= 99 then
        raise exception 'Copy limit changed; retry with a new request';
      end if;
      update public.cards
      set copies = copies + 1
      where id = owned.id
      returning * into owned;
    else
      select *
      into template
      from public.bf_animal_catalog
      where id = pick.catalog_id;
      insert into public.cards(
        owner_id, name, element, power, category, rarity, source_catalog_id,
        species, art_seed, description
      )
      values (
        p_user, template.name, template.element, template.power, 'Animal',
        template.rarity, template.id, template.species, template.art_seed,
        'An animal found in a crate. Rarity is cosmetic; Power never scales with rarity or level.'
      )
      returning * into owned;
    end if;

    result := result || jsonb_build_array(to_jsonb(owned));
  end loop;
  return result;
end;
$function$;

commit;
