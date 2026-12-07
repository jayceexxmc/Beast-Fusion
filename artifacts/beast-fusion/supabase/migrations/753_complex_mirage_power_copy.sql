begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

update public.bf_complex_ability_catalog
set description = 'Limit 1 per deck. Copy the Power of your last played card when played. Stay disguised until revealed or damaged; damage returns this card to its original Power.',
    deck_limit = 1
where id = 'mirage';

do $migration$
begin
  if not exists (
    select 1
    from public.bf_complex_ability_catalog
    where id = 'mirage'
      and deck_limit = 1
      and description like 'Limit 1 per deck.%'
  ) then
    raise exception 'Mirage must describe its copied Power and be limited to one per deck';
  end if;
end
$migration$;

commit;
