begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';
set local bf.complex_ability_migration = 'on';

with new_abilities(id, name, description, sort_offset) as (
  values
    ('nip_the_bud', 'Nip the Bud', 'Destroy a hidden enemy in this lane. If successful, gain +4 Power.', 1),
    ('tidal_splash', 'Tidal Splash', 'When played, randomly either move up to two enemies in this lane to other lanes, even if hidden, or gain +1–3 Power for each enemy here.', 2),
    ('eruption', 'Eruption', 'When played, randomly select five cards on the field. Allies gain +1–3 Power and enemies lose 1–4 Power.', 3),
    ('puff_away', 'Puff Away', 'Starting next turn, this card may move to another lane once per turn. When it moves, gain +1–3 Power and has a 20% chance to leave an equal-Power clone with no ability in its previous slot.', 4),
    ('starry_way', 'Starry Way', 'Whenever an allied card moves, it gains +1–3 Power.', 5),
    ('assimilation', 'Assimilation', 'When played, steal an enemy card in this lane. When this card is destroyed, the stolen card has a 50% chance to return to its owner or be destroyed.', 6),
    ('possession', 'Possession', 'When played, steal a random enemy card and transform into its exact clone on your side. If destroyed, return the enemy card at half Power and return Phasmos to this lane with no ability and half its Power.', 7),
    ('big_step', 'Big Step', 'Starting next turn, this card may move once per turn. Moving left gives all allies +1 Power; moving middle may play a random card from either hand here; moving right gives enemies there −1 Power.', 8),
    ('kings_decree', 'King''s Decree', 'Cards cannot be played in this lane unless their Power is higher than this card''s.', 9),
    ('stardust', 'Stardust', 'Give +1 Power to two random cards on the field. This card gains +1 Power for each successful Power gain it grants.', 10),
    ('kamoflauge', 'Kamoflauge', 'This ability is hidden from enemies until first targeted. Enemy abilities that target this card are reflected back at the enemy instead.', 11),
    ('grav_shift', 'Grav Shift', 'Move all enemies in this lane to another random lane. Each card moved has a 25% chance to activate its ability again.', 12),
    ('beam_blast', 'Beam Blast', 'When played, reveal all hidden cards in this lane. Gain +2–6 Power for each card revealed.', 13),
    ('wind_slicer', 'Wind Slicer', 'This card can move twice. Its first move deals −3 Power to a random enemy; its second move deals −5 Power to a random enemy.', 14)
), next_order as (
  select coalesce(max(sort_order), 0) as value from public.bf_complex_ability_catalog
)
insert into public.bf_complex_ability_catalog(
  id, name, description, deck_limit, lane_limit, sort_order, fakimal_only
)
select abilities.id, abilities.name, abilities.description, null, null, next_order.value + abilities.sort_offset, true
from new_abilities abilities
cross join next_order
on conflict (id) do update set
  name = excluded.name,
  description = excluded.description,
  deck_limit = excluded.deck_limit,
  lane_limit = excluded.lane_limit,
  sort_order = excluded.sort_order,
  fakimal_only = true;

do $migration$
declare
  v_expected integer;
  v_updated integer;
begin
  with assignments(aliases, ability_id) as (
    values
      (array['krenshaw']::text[], 'nip_the_bud'),
      (array['abyssmalrus']::text[], 'tidal_splash'),
      (array['magctopus']::text[], 'eruption'),
      (array['aethyrdrift']::text[], 'puff_away'),
      (array['zephyrax']::text[], 'starry_way'),
      (array['tentaviathan']::text[], 'assimilation'),
      (array['phasmos']::text[], 'possession'),
      (array['bootemis']::text[], 'big_step'),
      (array['aurex']::text[], 'kings_decree'),
      (array['lunarch']::text[], 'stardust'),
      (array['k''ameos']::text[], 'kamoflauge'),
      (array['maskolo','moskolo']::text[], 'grav_shift'),
      (array['neon gulper']::text[], 'beam_blast'),
      (array['owlyniun','olyniun']::text[], 'wind_slicer')
  )
  select count(*) into v_expected
  from assignments mapping
  join public.bf_fakimal_catalog fakimal
    on lower(btrim(fakimal.name)) = any(mapping.aliases);

  if v_expected <> 14 then
    raise exception 'Expected all 14 mapped Fakimals, found %; verify the Fakimal catalog names before applying these abilities', v_expected;
  end if;

  with assignments(aliases, ability_id) as (
    values
      (array['krenshaw']::text[], 'nip_the_bud'),
      (array['abyssmalrus']::text[], 'tidal_splash'),
      (array['magctopus']::text[], 'eruption'),
      (array['aethyrdrift']::text[], 'puff_away'),
      (array['zephyrax']::text[], 'starry_way'),
      (array['tentaviathan']::text[], 'assimilation'),
      (array['phasmos']::text[], 'possession'),
      (array['bootemis']::text[], 'big_step'),
      (array['aurex']::text[], 'kings_decree'),
      (array['lunarch']::text[], 'stardust'),
      (array['k''ameos']::text[], 'kamoflauge'),
      (array['maskolo','moskolo']::text[], 'grav_shift'),
      (array['neon gulper']::text[], 'beam_blast'),
      (array['owlyniun','olyniun']::text[], 'wind_slicer')
  )
  update public.bf_fakimal_catalog fakimal
  set complex_ability_id = mapping.ability_id,
      updated_at = clock_timestamp()
  from assignments mapping
  where lower(btrim(fakimal.name)) = any(mapping.aliases);

  get diagnostics v_updated = row_count;
  if v_updated <> 14 then
    raise exception 'Updated % Fakimal ability assignments; expected 14', v_updated;
  end if;
end
$migration$;

select set_config('bf.complex_ability_migration', 'on', true);
update public.cards card
set complex_ability_id = fakimal.complex_ability_id
from public.bf_fakimal_catalog fakimal
where card.category = 'Fakimal'
  and card.fakimal_catalog_id = fakimal.id
  and card.complex_ability_id is distinct from fakimal.complex_ability_id;

do $migration$
begin
  if exists (
    select 1
    from public.bf_complex_ability_catalog ability
    where ability.id in (
      'nip_the_bud','tidal_splash','eruption','puff_away','starry_way','assimilation','possession',
      'big_step','kings_decree','stardust','kamoflauge','grav_shift','beam_blast','wind_slicer'
    )
      and not ability.fakimal_only
  ) then
    raise exception 'A Fakimal-only ability was not protected from regular catalog assignment';
  end if;

  if exists (
    select 1
    from public.bf_fakimal_catalog fakimal
    join (values
      ('krenshaw', 'nip_the_bud'),
      ('abyssmalrus', 'tidal_splash'),
      ('magctopus', 'eruption'),
      ('aethyrdrift', 'puff_away'),
      ('zephyrax', 'starry_way'),
      ('tentaviathan', 'assimilation'),
      ('phasmos', 'possession'),
      ('bootemis', 'big_step'),
      ('aurex', 'kings_decree'),
      ('lunarch', 'stardust'),
      ('k''ameos', 'kamoflauge'),
      ('maskolo', 'grav_shift'),
      ('moskolo', 'grav_shift'),
      ('neon gulper', 'beam_blast'),
      ('owlyniun', 'wind_slicer'),
      ('olyniun', 'wind_slicer')
    ) expected(name, ability_id) on lower(btrim(fakimal.name)) = expected.name
    where fakimal.complex_ability_id <> expected.ability_id
  ) then
    raise exception 'A Fakimal does not have its assigned signature ability';
  end if;
end
$migration$;

notify pgrst, 'reload schema';
commit;
