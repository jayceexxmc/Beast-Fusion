-- Keep existing puzzles on the original three habitats. Only newly created
-- puzzles opt into the expanded catalog, independent of browser or device.
begin;

alter table public.bf_beastdoku_puzzles
  add column if not exists biome_catalog_version smallint not null default 1
  check (biome_catalog_version >= 1);
alter table public.bf_beastdoku_puzzles
  alter column biome_catalog_version set default 2;

-- Preserve the live reward values, hint fields, grants and validation logic.
-- Fail explicitly if the canonical response shape has changed.
do $migration$
declare
  v_definition text;
  v_updated text;
begin
  v_definition := pg_get_functiondef('public.bf_beastdoku_state(uuid,uuid)'::regprocedure);
  if position('''biome_catalog_version'',p.biome_catalog_version' in v_definition) > 0 then
    return;
  end if;
  v_updated := replace(
    v_definition,
    '''id'',p.id,''number'',p.number',
    '''id'',p.id,''biome_catalog_version'',p.biome_catalog_version,''number'',p.number'
  );
  if v_updated = v_definition then
    raise exception 'Beastdoku state response changed; inspect it before adding biome metadata';
  end if;
  execute v_updated;
end
$migration$;

comment on column public.bf_beastdoku_puzzles.biome_catalog_version is
  'Frozen visual habitat catalog. 1 = original three; 2 = nineteen habitats. Does not affect puzzle rules or rewards.';
commit;
