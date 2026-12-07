begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

update public.bf_complex_ability_catalog
set description = case id
  when 'reclaim' then 'The first time this card is destroyed outside Dead Zone, return it to hand with +2 Power. Any later destruction is permanent.'
  when 'massive' then 'Gain +4 Power if played on Turn 5 or later.'
end
where id in ('reclaim','massive');

commit;
