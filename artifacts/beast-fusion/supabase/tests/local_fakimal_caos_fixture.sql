\set ON_ERROR_STOP on
with available_ability as (
  select ability.id
  from public.bf_complex_ability_catalog ability
  where not ability.fakimal_only
    and not exists (
      select 1 from public.bf_fakimal_catalog assigned
      where assigned.complex_ability_id = ability.id
    )
  order by ability.sort_order, ability.id
  limit 1
), added as (
  insert into public.bf_fakimal_catalog(
    name, element, power, rarity, complex_ability_id, created_by, create_request
  )
  select 'Caos', 'Air', 4, 'one_of_one', available_ability.id,
    '70200000-0000-0000-0000-000000000001', gen_random_uuid()
  from available_ability
  returning id, name, element, power, rarity
)
insert into public.cards(owner_id, name, element, power, category, rarity, copies, discovery_identity)
select '70200000-0000-0000-0000-000000000001', name, element, power, 'Fakimal', rarity, 1,
  'fakimal-caos-test:' || id::text
from added;
