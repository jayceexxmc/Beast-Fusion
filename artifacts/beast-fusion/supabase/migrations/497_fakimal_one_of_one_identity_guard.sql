begin;

drop index if exists public.cards_fakimal_one_of_one_global_identity;

-- Generated discovery IDs can differ for duplicate insert attempts, so also
-- enforce uniqueness by visible card identity across every owner.
create unique index cards_fakimal_one_of_one_name_element
  on public.cards (lower(btrim(name)), element)
  where category = 'Fakimal' and rarity = 'one_of_one' and copies > 0;

-- Stable source IDs remain unique even if an admin later renames the card.
create unique index cards_fakimal_one_of_one_source
  on public.cards (source_catalog_id)
  where category = 'Fakimal' and rarity = 'one_of_one'
    and copies > 0 and source_catalog_id is not null;

create unique index cards_fakimal_one_of_one_discovery
  on public.cards (lower(btrim(discovery_identity)))
  where category = 'Fakimal' and rarity = 'one_of_one'
    and copies > 0 and nullif(btrim(discovery_identity), '') is not null;

commit;
