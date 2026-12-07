begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

update public.bf_complex_ability_catalog
set description = 'Double all Power changes to your cards in this lane. If this Hoard is Mythic, only double Power gains.'
where id = 'hoard';

update public.bf_complex_ability_catalog
set description = 'When revealed, gain the combined Base Power of destroyed friendly cards. Mythics gain the Power of all destroyed cards.'
where id = 'consumer';

do $verify_descriptions$
begin
  if not exists (
    select 1 from public.bf_complex_ability_catalog
    where id = 'hoard'
      and description = 'Double all Power changes to your cards in this lane. If this Hoard is Mythic, only double Power gains.'
      and deck_limit = 1
  ) then
    raise exception 'Hoard description or deck limit is incorrect.';
  end if;
  if not exists (
    select 1 from public.bf_complex_ability_catalog
    where id = 'consumer'
      and description = 'When revealed, gain the combined Base Power of destroyed friendly cards. Mythics gain the Power of all destroyed cards.'
      and deck_limit = 1
  ) then
    raise exception 'Consumer description or deck limit is incorrect.';
  end if;
end
$verify_descriptions$;

commit;
