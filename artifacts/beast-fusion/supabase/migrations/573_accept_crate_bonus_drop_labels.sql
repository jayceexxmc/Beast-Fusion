begin;
set local lock_timeout='5s';

do $patch_crate_bonus_drop_label$
declare
  v_definition text;
  v_old text := $old$entry-ARRAY['kind','key','quantity','chance_basis_points']$old$;
  v_new text := $new$entry-ARRAY['kind','key','quantity','chance_basis_points','label']$new$;
begin
  v_definition:=pg_get_functiondef(
    'public.bf_admin_save_crate_before_dual_art_356(jsonb)'::regprocedure
  );
  if position(v_old in v_definition)>0 then
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  elsif position(v_new in v_definition)=0 then
    raise exception 'Unexpected crate bonus-drop validation definition';
  end if;
end
$patch_crate_bonus_drop_label$;

do $patch_crate_save_response_compatibility$
declare
  v_definition text;
  v_old text := $old$return jsonb_build_object('saved_key',v_key,'crate',v_saved_crate);$old$;
  v_new text := $new$if p_payload->>'_response_version'='2' then
    return jsonb_build_object('saved_key',v_key,'crate',v_saved_crate);
  end if;
  return public.bf_admin_crate_catalog();$new$;
begin
  v_definition:=pg_get_functiondef('public.bf_admin_save_crate(jsonb)'::regprocedure);
  if position(v_old in v_definition)>0 then
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  elsif position(v_new in v_definition)=0 then
    raise exception 'Unexpected crate-save response definition';
  end if;
end
$patch_crate_save_response_compatibility$;

notify pgrst, 'reload schema';
commit;
