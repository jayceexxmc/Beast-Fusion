begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

insert into public.bf_complex_ability_catalog
  (id, name, description, deck_limit, lane_limit, sort_order, fakimal_only)
values
  ('vore', 'Vore', 'When revealed, destroy all other cards in this lane and add their Current Power to this card.', null, null, 88, false),
  ('resurrect', 'Resurrect', 'When revealed, revive the last allied card destroyed last turn into this lane if there is room.', null, null, 89, false),
  ('execution', 'Execution', 'The next card you play after this is destroyed, this gains Power equal to its rarity tier: +1 Common through +6 Mythical.', null, null, 90, false),
  ('shove', 'Shove', 'When revealed, move all cards in this lane one lane to the right when possible. Gain +1 Power for each card that moves.', null, null, 91, false)
on conflict (id) do update set
  name = excluded.name,
  description = excluded.description,
  deck_limit = excluded.deck_limit,
  lane_limit = excluded.lane_limit,
  sort_order = excluded.sort_order,
  fakimal_only = excluded.fakimal_only;

update public.bf_complex_ability_catalog
set description = 'Limit 1 per deck. When revealed, gain the combined Base Power of all destroyed friendly cards.',
    deck_limit = 1
where id = 'consumer';

update public.bf_complex_ability_catalog
set description = 'At the end of each turn when no lane factor or enemy ability targeted this card, gain 1–4 Power.'
where id = 'shell';

create temporary table complex_new_ability_assignments on commit drop as
with mythic_pool as (
  select id, row_number() over(order by md5(id::text || ':complex-abilities-698-mythic')) as position
  from public.bf_animal_catalog
  where rarity = 'mythical'
),
mythic_assignments as (
  select id,
    case position
      when 1 then 'vore'
      when 2 then 'resurrect'
      when 3 then 'execution'
      when 4 then 'shove'
    end as ability_id
  from mythic_pool
  where position <= 4
),
other_pool as (
  select id, row_number() over(order by md5(id::text || ':complex-abilities-698-other')) as position
  from public.bf_animal_catalog
  where rarity in ('common', 'uncommon', 'rare', 'epic', 'legendary')
),
other_assignments as (
  select id,
    case
      when position <= 5 then 'vore'
      when position <= 10 then 'resurrect'
      when position <= 15 then 'execution'
      else 'shove'
    end as ability_id
  from other_pool
  where position <= 20
)
select id, ability_id from mythic_assignments
union all
select id, ability_id from other_assignments;

update public.bf_animal_catalog animal
set complex_ability_id = assignment.ability_id
from complex_new_ability_assignments assignment
where animal.id = assignment.id;

select set_config('bf.complex_ability_migration', 'on', true);
update public.cards card
set complex_ability_id = assignment.ability_id
from complex_new_ability_assignments assignment
where card.category = 'Animal'
  and card.source_catalog_id = assignment.id
  and card.complex_ability_id is distinct from assignment.ability_id;

do $verify$
begin
  if not exists (
    select 1 from public.bf_complex_ability_catalog
    where id = 'consumer' and deck_limit = 1
      and description like 'Limit 1 per deck.%'
  ) then
    raise exception 'Consumer must be limited to one card per deck.';
  end if;
  if not exists (
    select 1 from public.bf_complex_ability_catalog
    where id = 'shell' and description like '%gain 1–4 Power.'
  ) then
    raise exception 'Shell must grant between 1 and 4 Power.';
  end if;
  if (select count(*) from public.bf_complex_ability_catalog where id in ('vore','resurrect','execution','shove')) <> 4 then
    raise exception 'One or more new Complex Mode abilities are missing.';
  end if;
  if (select count(*) from complex_new_ability_assignments) <> 24 then
    raise exception 'Expected four Mythical and twenty additional animal assignments.';
  end if;
  if exists (
    select ability_id
    from complex_new_ability_assignments assignment
    join public.bf_animal_catalog animal using (id)
    group by ability_id
    having count(*) <> 6 or count(*) filter (where animal.rarity = 'mythical') < 1
  ) then
    raise exception 'Each new ability needs six animal assignments, including a Mythical.';
  end if;
  if exists (
    select 1
    from complex_new_ability_assignments assignment
    join public.bf_animal_catalog animal using (id)
    where animal.complex_ability_id is distinct from assignment.ability_id
  ) then
    raise exception 'Animal catalog ability assignments did not persist.';
  end if;
  if exists (
    select 1
    from public.cards card
    join complex_new_ability_assignments assignment on assignment.id = card.source_catalog_id
    where card.category = 'Animal'
      and card.complex_ability_id is distinct from assignment.ability_id
  ) then
    raise exception 'Owned Animal cards did not receive the catalog ability updates.';
  end if;
end
$verify$;

notify pgrst, 'reload schema';
commit;
