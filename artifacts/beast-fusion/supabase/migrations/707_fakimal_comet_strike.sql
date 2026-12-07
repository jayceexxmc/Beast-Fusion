begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';
set local bf.complex_ability_migration = 'on';

insert into public.bf_complex_ability_catalog(
  id, name, description, deck_limit, lane_limit, sort_order, fakimal_only
)
select
  'comet_strike',
  'Comet Strike',
  'When this card is revealed, randomly deal 0, −1, or −2 damage to all revealed cards on the field. Hidden cards are unaffected.',
  null,
  null,
  coalesce(max(sort_order), 0) + 15,
  true
from public.bf_complex_ability_catalog
on conflict (id) do update set
  name = excluded.name,
  description = excluded.description,
  deck_limit = excluded.deck_limit,
  lane_limit = excluded.lane_limit,
  sort_order = excluded.sort_order,
  fakimal_only = true;

do $migration$
declare
  v_count integer;
begin
  select count(*) into v_count
  from public.bf_fakimal_catalog
  where lower(btrim(name)) = 'caos';

  if v_count <> 1 then
    raise exception 'Expected exactly one Fakimal named Caos, found %; confirm its catalog name before assigning Comet Strike.', v_count;
  end if;

  update public.bf_fakimal_catalog
  set complex_ability_id = 'comet_strike',
      updated_at = clock_timestamp()
  where lower(btrim(name)) = 'caos';

  update public.cards card
  set complex_ability_id = 'comet_strike'
  from public.bf_fakimal_catalog fakimal
  where lower(btrim(fakimal.name)) = 'caos'
    and card.category = 'Fakimal'
    and card.fakimal_catalog_id = fakimal.id
    and card.complex_ability_id is distinct from 'comet_strike';

  if exists (
    select 1
    from public.bf_complex_ability_catalog
    where id = 'comet_strike'
      and (not fakimal_only or deck_limit is not null or lane_limit is not null)
  ) then
    raise exception 'Comet Strike must remain Fakimal-only without deck or lane limits.';
  end if;

  if exists (
    select 1
    from public.bf_animal_catalog
    where complex_ability_id = 'comet_strike'
  ) then
    raise exception 'Comet Strike must not be assigned to regular animal cards.';
  end if;
end
$migration$;

notify pgrst, 'reload schema';
commit;
