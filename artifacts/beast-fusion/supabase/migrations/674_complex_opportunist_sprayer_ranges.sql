begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

update public.bf_complex_ability_catalog
set description = case id
  when 'opportunist' then 'Whenever an enemy card is played in this lane, gain a random +1 or +2 Power.'
  when 'sprayer' then 'When revealed, reduce each enemy card in this lane by a random 1–3 Power.'
end
where id in ('opportunist', 'sprayer');

do $verify$
begin
  if not exists (
    select 1 from public.bf_complex_ability_catalog
    where id = 'opportunist'
      and description = 'Whenever an enemy card is played in this lane, gain a random +1 or +2 Power.'
  ) then
    raise exception 'Opportunist description did not persist.';
  end if;

  if not exists (
    select 1 from public.bf_complex_ability_catalog
    where id = 'sprayer'
      and description = 'When revealed, reduce each enemy card in this lane by a random 1–3 Power.'
  ) then
    raise exception 'Sprayer description did not persist.';
  end if;
end
$verify$;

notify pgrst, 'reload schema';
commit;
