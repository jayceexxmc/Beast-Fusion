begin;

set search_path = public, pg_temp;

update public.bf_complex_ability_catalog
set description = 'At end of turn, gain +2 Power for each allied card in this lane sharing an element, and lose the bonus if it stops matching. Mythical cards gain or lose 3 per match.'
where id = 'synergy_link';

do $$
begin
  if not exists (
    select 1
    from public.bf_complex_ability_catalog
    where id = 'synergy_link'
      and description = 'At end of turn, gain +2 Power for each allied card in this lane sharing an element, and lose the bonus if it stops matching. Mythical cards gain or lose 3 per match.'
  ) then
    raise exception 'Synergy Link must grant +2 per match to regular cards and +3 to Mythical cards.';
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
