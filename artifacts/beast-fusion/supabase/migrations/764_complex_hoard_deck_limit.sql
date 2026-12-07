begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

update public.bf_complex_ability_catalog
set description = 'Limit 1 per deck. Double Power gained by cards in this lane. Immune cards are unaffected.',
    deck_limit = 1
where id = 'hoard';

do $migration$
begin
  if not exists (
    select 1
    from public.bf_complex_ability_catalog
    where id = 'hoard'
      and deck_limit = 1
      and description like 'Limit 1 per deck.%'
  ) then
    raise exception 'Hoard must be limited to one per deck';
  end if;
end
$migration$;

commit;
