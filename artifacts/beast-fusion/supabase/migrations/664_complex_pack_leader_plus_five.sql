begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

update public.bf_complex_ability_catalog
set description='Your lane total gains +5 for each occupied slot beyond your side’s original four.'
where id='pack_leader';

do $verify$
begin
  if not exists(
    select 1 from public.bf_complex_ability_catalog
    where id='pack_leader'
      and description='Your lane total gains +5 for each occupied slot beyond your side’s original four.'
  ) then
    raise exception 'Pack Leader +5 description did not persist.';
  end if;
end
$verify$;

notify pgrst,'reload schema';
commit;
