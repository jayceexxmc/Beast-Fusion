begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

update public.bf_complex_ability_catalog
set description='If this is the only card on your side of the lane, gain +2–4 Power, or +3–6 if Mythical. Double that gain if the enemy has only one revealed card in this lane as well.'
where id='lone_hunter';

commit;
