begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

update public.bf_complex_ability_catalog
set description = 'When revealed, destroy all other allied cards in this lane and add their Current Power to this card. Mythical Vore has a 33% chance to spit one destroyed ally back into the lane.'
where id = 'vore';

commit;
