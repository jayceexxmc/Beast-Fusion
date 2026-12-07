begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

update public.bf_complex_ability_catalog
set description='Reduce Power damage dealt to allied cards in this lane by 1. The first time this reduces damage each turn, gain a random +1–3 Power.'
where id='thick_skin';

commit;
