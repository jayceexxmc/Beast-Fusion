begin;

-- The trigger has a PL/pgSQL variable named "kind" as well as selecting
-- from bf_cosmetic_catalog, so seeded tie-breaking must qualify both columns.
do $fix_seeded_cosmetic_randomness$
declare
  definition text;
  old_expression text := 'md5(current_setting(''bf.crate_preload_seed'',true)||kind||'':''||key)';
  fixed_expression text := 'md5(current_setting(''bf.crate_preload_seed'',true)||public.bf_cosmetic_catalog.kind||'':''||public.bf_cosmetic_catalog.key)';
begin
  definition := pg_get_functiondef('public.bf_crate_bonus_item_drops()'::regprocedure);
  if position(fixed_expression in definition) > 0 then
    null;
  elsif position(old_expression in definition) = 0 then
    raise exception 'Unexpected seeded cosmetic random ordering';
  else
    execute replace(definition, old_expression, fixed_expression);
  end if;
end
$fix_seeded_cosmetic_randomness$;

commit;
