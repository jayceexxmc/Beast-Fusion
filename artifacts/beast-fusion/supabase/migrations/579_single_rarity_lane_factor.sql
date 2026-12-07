begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

update public.bf_complex_ability_catalog
set description='Limit 1 per deck. When revealed, randomly change this lane factor to another factor without creating a second rarity-restricted lane.'
where id='eco_builder';

commit;
