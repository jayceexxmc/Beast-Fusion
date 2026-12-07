begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

update public.bf_complex_ability_catalog
set description='Limit 1 per lane per player. Gain +5 Power, but this card cannot move between lanes.',
    lane_limit=1
where id='heavy';

do $verify$
begin
  if not exists (
    select 1
    from public.bf_complex_ability_catalog
    where id='heavy'
      and lane_limit=1
      and description='Limit 1 per lane per player. Gain +5 Power, but this card cannot move between lanes.'
  ) then
    raise exception 'Heavy lane limit did not update.';
  end if;
end
$verify$;

notify pgrst,'reload schema';
commit;
