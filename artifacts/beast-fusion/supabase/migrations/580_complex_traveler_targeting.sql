begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

update public.bf_complex_ability_catalog
set description='At end of turn, move to an available lane your side is not already winning.'
where id='traveler';

commit;
