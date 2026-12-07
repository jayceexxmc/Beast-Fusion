\set ON_ERROR_STOP on

do $test$
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;

  if not exists (
    select 1
    from public.bf_complex_ability_catalog
    where id='heavy'
      and lane_limit=1
      and description='Limit 1 per lane per player. Gain +5 Power, but this card cannot move between lanes.'
  ) then
    raise exception 'Heavy must advertise and persist its one-per-player-per-lane rule.';
  end if;
end
$test$;
