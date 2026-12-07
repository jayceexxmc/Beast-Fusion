\set ON_ERROR_STOP on
begin;
do $test$
begin
  if current_database() <> 'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;
  if not exists (
    select 1
    from public.bf_complex_ability_catalog
    where id = 'synergy_link'
      and description = 'At end of turn, gain +2 Power for each allied card in this lane sharing an element, and lose the bonus if it stops matching. Mythical cards gain or lose 3 per match.'
  ) then
    raise exception 'Synergy Link must grant +2 to regular cards and +3 to Mythical cards.';
  end if;
end
$test$;
rollback;
