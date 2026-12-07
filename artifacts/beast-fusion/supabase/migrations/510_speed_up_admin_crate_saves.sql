begin;

-- The layered save wrappers used to build the full admin catalog at each
-- layer, even though every parent discarded that result. Return a cheap
-- acknowledgement from these internal-only wrappers so the public save RPC
-- builds the catalog once, after all crate changes have committed.
do $patch_admin_crate_save_returns$
declare
  v_oid oid;
  v_definition text;
  v_old text := $old$return public.bf_admin_crate_catalog();$old$;
  v_new text := $new$return '{}'::jsonb;$new$;
  v_targets oid[] := array[
    'public.bf_admin_save_crate_before_dual_art_356(jsonb)'::regprocedure::oid,
    'public.bf_admin_save_crate_before_exclusive_412(jsonb)'::regprocedure::oid
  ];
begin
  foreach v_oid in array v_targets loop
    v_definition := pg_get_functiondef(v_oid);
    if position(v_old in v_definition) > 0 then
      v_definition := replace(v_definition, v_old, v_new);
      execute v_definition;
    elsif position(v_new in v_definition) = 0 then
      raise exception 'Unexpected crate-save wrapper definition: %', v_oid::regprocedure;
    end if;
  end loop;
end
$patch_admin_crate_save_returns$;

notify pgrst, 'reload schema';
commit;
