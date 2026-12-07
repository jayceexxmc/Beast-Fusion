begin;

set search_path = public, pg_temp;

update public.bf_complex_ability_catalog
set description = 'At end of turn, gain +3 Power for each allied card in this lane sharing an element, and lose the bonus if it stops matching. Mythical cards gain or lose 3 per match.'
where id = 'synergy_link';

do $$
begin
  if not exists (
    select 1 from public.bf_complex_ability_catalog
    where id = 'synergy_link'
      and description like '%gain +3 Power for each allied card%'
      and description like '%gain or lose 3 per match%'
  ) then
    raise exception 'Synergy Link ability description was not updated.';
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
