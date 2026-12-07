begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

update public.bf_complex_ability_catalog
set description='On reveal, gain +3 Power for each enemy card in this lane with lower Current Power than this card. Gain +3 whenever a lower-Power enemy card is played or moved into this lane.'
where id='predator';

commit;
