begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

update public.bf_complex_ability_catalog
set description = case id
  when 'herd' then 'Beginning at the end of the turn after this card is played, copy it into an open slot in this lane each turn. Each copy keeps Base Power and elements but has no ability.'
  when 'tithe' then 'Limit 4 per deck. At the end of each turn, transfer 1–2 Power from this card to the highest-Power non-Tithe card in your hand.'
end
where id in ('herd', 'tithe');

commit;
