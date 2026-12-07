begin;
do $$
declare definition text:=pg_get_functiondef(
 'public.bf_catalog_validate_fusion_pack_pick(uuid,text,jsonb)'::regprocedure);
 anchor text:=$anchor$v_v_identity text:=coalesce(p_choice->>'discovery_identity',p_choice->>'identity')$anchor$;
 replacement text:=$replacement$v_identity text:=coalesce(p_choice->>'discovery_identity',p_choice->>'identity')$replacement$;
begin
 if position(anchor in definition)>0 then execute replace(definition,anchor,replacement);
 elsif position(replacement in definition)>0 then null;
 else raise exception 'Unexpected cached Fusion pick identity declaration';end if;
end $$;
notify pgrst,'reload schema';
commit;
