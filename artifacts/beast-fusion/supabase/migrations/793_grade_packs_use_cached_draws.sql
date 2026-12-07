begin;
do $$
declare definition text:=pg_get_functiondef(
 'public.bf_catalog_memory_open(uuid,uuid,text,bigint,text,jsonb,jsonb,text)'::regprocedure);
 anchor text:=$anchor$if p_key in('cosmetic','variant_pack','graded_card','mythic_plus','unique')$anchor$;
 replacement text:=$replacement$if p_key in('cosmetic','variant_pack','mythic_plus','unique')$replacement$;
begin
 if position(replacement in definition)>0 then null;
 elsif position(anchor in definition)>0 then execute replace(definition,anchor,replacement);
 else raise exception 'Unexpected cached graded-pack validation';end if;
end $$;
notify pgrst,'reload schema';
commit;
