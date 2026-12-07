begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $$
begin
  if not exists (select 1 from public.bf_complex_ability_catalog where id = 'commander') then
    raise exception 'Commander is missing from the Complex Mode ability catalog.';
  end if;
end
$$;

update public.bf_complex_ability_catalog
set description = 'Play one additional card this turn. If this card is Mythical, instead play two cards for free next turn.'
where id = 'commander';

notify pgrst, 'reload schema';
commit;
