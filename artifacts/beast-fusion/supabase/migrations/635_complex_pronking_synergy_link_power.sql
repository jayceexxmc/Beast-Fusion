begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

update public.bf_complex_ability_catalog
set description='Jump to a different lane once per turn. Gain +1 Power when it successfully moves.'
where id='pronking';

update public.bf_complex_ability_catalog
set description='At the end of each turn, gain +2 Power for each other allied card in this lane sharing at least one element, and lose 2 when one no longer qualifies.'
where id='synergy_link';

do $$
begin
  if not exists(select 1 from public.bf_complex_ability_catalog where id='pronking'
    and description='Jump to a different lane once per turn. Gain +1 Power when it successfully moves.')
    or not exists(select 1 from public.bf_complex_ability_catalog where id='synergy_link'
    and description='At the end of each turn, gain +2 Power for each other allied card in this lane sharing at least one element, and lose 2 when one no longer qualifies.') then
    raise exception 'Complex Mode movement ability descriptions were not updated.';
  end if;
end $$;

commit;
