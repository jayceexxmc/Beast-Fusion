begin;

-- Keep the PL/pgSQL variable separate from bf_crate_inventory.crate_key.
-- Otherwise ON CONFLICT(user_id, crate_key) is ambiguous in the cached crate
-- reward branch and the whole level-claim transaction rolls back.
do $migration$
declare
  current_definition text := pg_get_functiondef('public.bf_care_level_loot(uuid,uuid)'::regprocedure);
  updated_definition text;
begin
  if position('v_crate_key text;' in current_definition) > 0 then
    return;
  end if;
  if position('crate_key text;' in current_definition) = 0 then
    raise exception 'Expected the Care Den level loot crate_key variable was not found';
  end if;

  updated_definition := replace(current_definition, 'crate_key text;', 'v_crate_key text;');
  updated_definition := replace(
    updated_definition,
    'crate_key := prepared->>''crate_key'';',
    'v_crate_key := prepared->>''crate_key'';'
  );
  updated_definition := replace(
    updated_definition,
    'public.bf_crate_config(crate_key)',
    'public.bf_crate_config(v_crate_key)'
  );
  updated_definition := replace(updated_definition, 'if crate_key is null', 'if v_crate_key is null');
  updated_definition := replace(
    updated_definition,
    'values(p_user, crate_key, 1)',
    'values(p_user, v_crate_key, 1)'
  );
  updated_definition := replace(
    updated_definition,
    '''crate_key'', crate_key',
    '''crate_key'', v_crate_key'
  );

  if updated_definition = current_definition
    or position('v_crate_key text;' in updated_definition) = 0
    or position('  crate_key text;' in updated_definition) > 0
    or position('    crate_key := prepared->>' in updated_definition) > 0
    or position('public.bf_crate_config(crate_key)' in updated_definition) > 0
    or position('values(p_user, crate_key, 1)' in updated_definition) > 0
    or position('''crate_key'', crate_key' in updated_definition) > 0
    or position('on conflict(user_id, crate_key)' in updated_definition) = 0 then
    raise exception 'Care Den crate_key variable rename did not match the expected function body';
  end if;

  execute updated_definition;
end
$migration$;

commit;
