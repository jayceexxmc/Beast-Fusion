-- Every Peggle scene now has its own painting. Expand new puzzles/matches only;
-- released catalogs and previously saved games retain their visual assignment.
begin;

alter table public.bf_beastdoku_puzzles
  alter column biome_catalog_version set default 4;

alter table public.bf_chess_games
  add column if not exists biome_catalog_version smallint not null default 3
  check (biome_catalog_version >= 1);
alter table public.bf_checkers_games
  add column if not exists biome_catalog_version smallint not null default 3
  check (biome_catalog_version >= 1);
alter table public.bf_chess_games alter column biome_catalog_version set default 4;
alter table public.bf_checkers_games alter column biome_catalog_version set default 4;

-- Preserve the current state/reward wrappers rather than replaying old RPCs.
do $migration$
declare
  v_signature text;
  v_definition text;
  v_updated text;
begin
  foreach v_signature in array array[
    'public.bf_chess_state(uuid,uuid,uuid)',
    'public.bf_checkers_state(uuid,uuid,uuid)'
  ] loop
    v_definition := pg_get_functiondef(v_signature::regprocedure);
    if position('''biome_catalog_version'',g.biome_catalog_version' in v_definition) > 0 then
      continue;
    end if;
    v_updated := replace(
      v_definition,
      '''id'',g.id,''number'',g.number',
      '''id'',g.id,''biome_catalog_version'',g.biome_catalog_version,''number'',g.number'
    );
    if v_updated = v_definition then
      raise exception 'Game state response changed; inspect % before adding biome metadata', v_signature;
    end if;
    execute v_updated;
  end loop;
end
$migration$;

comment on column public.bf_beastdoku_puzzles.biome_catalog_version is
  'Frozen visual catalog: 1 original three, 2 nineteen, 3 thirty-one, 4 fifty distinct scenes. Visual only.';
comment on column public.bf_chess_games.biome_catalog_version is
  'Frozen visual catalog: existing games use 3 (thirty-one); new games use 4 (fifty). Visual only.';
comment on column public.bf_checkers_games.biome_catalog_version is
  'Frozen visual catalog: existing games use 3 (thirty-one); new games use 4 (fifty). Visual only.';

notify pgrst, 'reload schema';
commit;
