-- Read-only visual metadata regression checks after migration 593.
begin;
do $test$
declare
  v_table text;
  v_default text;
  v_signature text;
begin
  foreach v_table in array array['bf_beastdoku_puzzles', 'bf_chess_games', 'bf_checkers_games'] loop
    select column_default into v_default from information_schema.columns
    where table_schema='public' and table_name=v_table and column_name='biome_catalog_version';
    if v_default is distinct from '4' then
      raise exception '% must assign the fifty-scene catalog to new games', v_table;
    end if;
  end loop;
  foreach v_signature in array array[
    'public.bf_chess_state(uuid,uuid,uuid)',
    'public.bf_checkers_state(uuid,uuid,uuid)'
  ] loop
    if position('''biome_catalog_version'',g.biome_catalog_version' in pg_get_functiondef(v_signature::regprocedure))=0 then
      raise exception '% must return its saved visual catalog', v_signature;
    end if;
  end loop;
end
$test$;
rollback;
