begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $migration$
declare
  relic record;
  updated_description text;
begin
  for relic in
    select id, description
    from public.bf_complex_roguelite_relics
    where description ilike '%allied cards%'
    for update
  loop
    updated_description := relic.description;
    updated_description := replace(
      updated_description,
      'Allied cards sharing an element with at least 2 other allied cards in their lane',
      'Your cards that share an element with at least two other cards you own in the same lane'
    );
    updated_description := replace(updated_description, 'Your allied cards', 'Your cards');
    updated_description := replace(updated_description, 'your allied cards', 'your cards');
    updated_description := replace(updated_description, 'other allied cards', 'other cards you own');
    updated_description := replace(updated_description, 'remaining allied cards', 'your remaining cards');
    updated_description := replace(updated_description, 'Allied Air cards', 'Your Air cards');
    updated_description := replace(updated_description, 'allied Air cards', 'your Air cards');
    updated_description := replace(updated_description, 'Allied Earth cards', 'Your Earth cards');
    updated_description := replace(updated_description, 'allied Earth cards', 'your Earth cards');
    updated_description := replace(updated_description, 'Allied Water cards', 'Your Water cards');
    updated_description := replace(updated_description, 'allied Water cards', 'your Water cards');
    updated_description := replace(updated_description, 'Allied cards', 'Your cards');
    updated_description := replace(updated_description, 'allied cards', 'your cards');

    update public.bf_complex_roguelite_relics
    set description = updated_description
    where id = relic.id;
  end loop;

  if exists (
    select 1
    from public.bf_complex_roguelite_relics
    where description ilike '%allied cards%'
  ) then
    raise exception 'Rogue Run relic descriptions still contain ambiguous allied-cards wording';
  end if;

  if not exists (
    select 1
    from public.bf_complex_roguelite_relics
    where id = 'elemental_bond'
      and description = 'Your cards that share an element with at least two other cards you own in the same lane gain +1 Power.'
  ) then
    raise exception 'Elemental Bond must use the clear player-owned wording';
  end if;
end
$migration$;

commit;
