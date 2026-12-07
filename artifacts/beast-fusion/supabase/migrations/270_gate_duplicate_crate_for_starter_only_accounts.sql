-- The Duplicates Only Crate should unlock only after a player owns an animal
-- beyond the starter set. Availability is checked by both purchase and open RPCs.
create or replace function public.bf_crate_config(p_key text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  cfg jsonb;
  c public.bf_crate_types;
  uid uuid := auth.uid();
  unowned integer;
  capacity integer;
  total_capacity integer;
  ready boolean;
  starter_only boolean;
begin
  cfg := public.bf_crate_config_before_admin_catalog(p_key);
  select * into c from public.bf_crate_types where key=p_key;
  if not found then raise exception 'Unknown crate'; end if;

  select coalesce((cfg->>'unowned_count')::integer, 0) into unowned;
  select coalesce(sum(99-k.copies), 0)::integer into capacity
    from public.bf_crate_candidates(uid, p_key, true) a
    join public.cards k on k.id=a.card_id;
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
    'available', coalesce((cfg->>'available')::boolean, false) and c.enabled and ready,
    'unavailable_reason', case
      when not c.enabled then 'This crate is not available right now.'
      when starter_only then 'Collect at least one non-starter animal to unlock the Duplicates Only Crate.'
      when total_capacity < c.card_count then 'There are not enough eligible cards or copies to fill this crate.'
      when unowned < c.guaranteed_new_cards then 'There are not enough new eligible cards available to fill this crate.'
      when capacity < c.guaranteed_duplicate_cards then 'There are not enough eligible copies available to fill this crate.'
      when not coalesce((cfg->>'available')::boolean, false) then cfg->>'unavailable_reason'
      else null
    end,
    'draw_rule', case
      when c.key='fusion' then 'All cards are guaranteed extra copies; no new species are awarded.'
      else c.guaranteed_new_cards || ' guaranteed new card(s), '
        || c.guaranteed_duplicate_cards || ' guaranteed duplicate(s); remaining cards each roll '
        || c.duplicate_chance || '% duplicate / ' || (100-c.duplicate_chance)
        || '% new. If new cards run out, remaining draws may be duplicates.'
    end
  );
  return cfg;
end
$$;

notify pgrst, 'reload schema';
