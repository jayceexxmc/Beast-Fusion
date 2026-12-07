begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

update public.bf_complex_roguelite_relics
set description = case id
  when 'withering_crown' then 'Your cards in your starting hand lose 2 Power at the beginning of the battle.'
  when 'hollow_heart' then 'Your highest-Power allied card loses 1 Power at the beginning of each turn.'
  when 'lane_lock' then 'The lane that will be locked is announced on Turns 1 and 2. It locks at the beginning of Turn 3, and you cannot play cards into it for the rest of the battle.'
  else description
end
where id in ('withering_crown', 'hollow_heart', 'lane_lock');

commit;
