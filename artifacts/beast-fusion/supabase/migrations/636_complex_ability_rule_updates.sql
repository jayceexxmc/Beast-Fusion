begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

update public.bf_complex_ability_catalog
set description = case id
  when 'reclaim' then 'When destroyed outside Dead Zone, return this card to hand with +2 Power. This can happen repeatedly.'
  when 'pack_hunter' then 'Gain +1 Power for each other allied card in this lane, plus +2 Power for each other allied Pack Hunter.'
  when 'predator' then 'On reveal, gain +3 Power, plus another +3 if a weaker enemy is already here. Gain +3 whenever a lower-Power enemy is played into this lane.'
  when 'thanatosis' then 'On reveal, keep this card’s Power and become immune to Power changes. After reveal, gain +1 Power at the end of each turn.'
  when 'herd' then 'Beginning at the end of the turn after this card is played, create one copy in an open slot in this lane each turn. Copies have no ability and gain +1 Power per copy created: the first gets +1, the second +2, and so on.'
  when 'grouper' then 'At the end of each turn, adjust this card by +2 Power for each other allied card in this lane.'
  when 'reinforcer' then 'When revealed, grant +1–2 Power to each allied card in an adjacent lane.'
  when 'catalyst' then 'When destroyed, trigger the abilities of other friendly cards in this lane.'
end
where id in ('reclaim', 'pack_hunter', 'predator', 'thanatosis', 'herd', 'grouper', 'reinforcer', 'catalyst');

commit;
