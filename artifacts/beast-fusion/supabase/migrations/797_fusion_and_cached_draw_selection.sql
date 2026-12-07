begin;
do $$
declare
 definition text:=pg_get_functiondef('public.bf_grant_crate_cards(uuid,text)'::regprocedure);
 memory_anchor text:=$anchor$if nullif(current_setting('bf.catalog_memory',true),'') is not null and not fusion_only then$anchor$;
 memory_replacement text:=$replacement$if nullif(current_setting('bf.catalog_memory',true),'') is not null and fusion_only then
   select * into pick from public.bf_catalog_memory_fusion_pick(p_user,p_key,is_duplicate,use_rarity_chances);
  elsif nullif(current_setting('bf.catalog_memory',true),'') is not null and not fusion_only then$replacement$;
 oracle_anchor text:=$oracle$elsif current_setting('bf.catalog_oracle_enabled',true)='true' then$oracle$;
 oracle_replacement text:=$oracle$elsif current_setting('bf.catalog_oracle_enabled',true)='true'
   and nullif(current_setting('bf.catalog_memory',true),'') is null then$oracle$;
begin
 if position(memory_replacement in definition)=0 then
  if position(memory_anchor in definition)=0 then raise exception 'Unexpected cached Fusion selection branch';end if;
  definition:=replace(definition,memory_anchor,memory_replacement);
 end if;
 if position(oracle_anchor in definition)>0 then
  definition:=replace(definition,oracle_anchor,oracle_replacement);
 end if;
 execute definition;
end $$;
notify pgrst,'reload schema';
commit;
