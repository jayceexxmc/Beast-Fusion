begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

update public.bf_complex_ability_catalog
set name = 'Nullifier',
    description = 'When played, choose a revealed enemy card in this lane. When revealed, nullify its ability.'
where id = 'nullified';

do $verify_nullifier$
begin
  if not exists (
    select 1
    from public.bf_complex_ability_catalog
    where id = 'nullified'
      and name = 'Nullifier'
      and description = 'When played, choose a revealed enemy card in this lane. When revealed, nullify its ability.'
  ) then
    raise exception 'The Nullifier ability label and targeting text were not updated.';
  end if;
end
$verify_nullifier$;

commit;
