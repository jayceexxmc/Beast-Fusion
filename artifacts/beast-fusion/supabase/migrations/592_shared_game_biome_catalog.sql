-- Keep existing three- and nineteen-habitat puzzles unchanged.
-- Only future puzzles use the shared Peggle/Beastdoku artwork expansion.
begin;
alter table public.bf_beastdoku_puzzles
  alter column biome_catalog_version set default 3;
comment on column public.bf_beastdoku_puzzles.biome_catalog_version is
  'Frozen visual habitat catalog: 1 = three; 2 = nineteen; 3 = thirty-one shared with Beast Peggle. Rules and rewards are unchanged.';
commit;
