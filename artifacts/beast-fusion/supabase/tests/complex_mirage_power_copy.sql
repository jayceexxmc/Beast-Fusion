begin;

do $test$
begin
  if not exists (
    select 1
    from public.bf_complex_ability_catalog
    where id = 'mirage'
      and deck_limit = 1
      and description like 'Limit 1 per deck.%'
      and position('last played card' in description) > 0
      and position('damaged' in description) > 0
  ) then
    raise exception 'Mirage must copy the last played card Power, revert on damage, and be limited to one per deck';
  end if;
end
$test$;

rollback;
