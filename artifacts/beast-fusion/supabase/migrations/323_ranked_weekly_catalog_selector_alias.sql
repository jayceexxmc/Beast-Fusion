begin;

-- The target row variable is named "a"; don't also use it as the catalog
-- relation alias in the correlated exclusive-card check.
do $patch$
declare
 definition text;
 old text;
 new text;
begin
 definition:=pg_get_functiondef('public.bf_ranked_settle()'::regprocedure);
 old:=$old$select * into a from public.bf_active_animal_catalog a
   where not coalesce((select d.exclusive from public.bf_shared_defaults d where d.identity='animal:'||a.id::text),false)
   order by (rarity='mythical') desc,id limit 1;$old$;
 if strpos(definition,old)=0 then
  raise exception 'Unexpected Ranked reward animal selector';
 end if;
 new:=$new$select catalog_animal.* into a from public.bf_active_animal_catalog catalog_animal
   where not coalesce((select d.exclusive from public.bf_shared_defaults d where d.identity='animal:'||catalog_animal.id::text),false)
   order by (catalog_animal.rarity='mythical') desc,catalog_animal.id limit 1;$new$;
 execute replace(definition,old,new);
end
$patch$;

notify pgrst,'reload schema';
commit;
