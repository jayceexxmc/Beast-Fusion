begin;
set local lock_timeout='5s';
set local statement_timeout='120s';
set local bf.complex_ability_migration='on';

update public.bf_complex_ability_catalog
set description='40% chance to gain +1 Power whenever an enemy is played in this lane or an adjacent lane. Mythical cards have a 50% chance.'
where id='territorial';

do $$
begin
  if not exists (
    select 1
    from public.bf_complex_ability_catalog
    where id='territorial'
      and description='40% chance to gain +1 Power whenever an enemy is played in this lane or an adjacent lane. Mythical cards have a 50% chance.'
  ) then
    raise exception 'Territorial ability description was not updated.';
  end if;
end
$$;

commit;
