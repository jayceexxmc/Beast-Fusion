begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

update public.bf_complex_ability_catalog
set description='On reveal, gain +3 Power. Gain +3 whenever an enemy finishes resolving in this lane below this card’s Current Power.'
where id='predator';

commit;
