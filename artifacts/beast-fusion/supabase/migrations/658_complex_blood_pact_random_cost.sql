begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

update public.bf_complex_ability_catalog
set description='Lose a random 1–3 Power to grant +2 Power to every other allied card in this lane.'
where id='blood_pact';

commit;
