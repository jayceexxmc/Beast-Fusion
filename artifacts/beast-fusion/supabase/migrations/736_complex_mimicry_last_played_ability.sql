begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

update public.bf_complex_ability_catalog
set description='Limit 1 per lane. Copy the ability of the last card you played and trigger it twice. If Mimicry is your first card, it has nothing to copy.'
where id='mimicry';

commit;
