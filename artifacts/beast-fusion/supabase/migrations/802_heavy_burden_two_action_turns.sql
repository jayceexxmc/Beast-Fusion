begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

update public.bf_complex_roguelite_relics
set description = 'Your first card played on turns with at least 2 play actions costs one additional play action.'
where id = 'heavy_burden'
  and cursed;

commit;
