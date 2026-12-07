begin;
set local lock_timeout='5s';

-- Nested opening wrappers need the reward receipt, not an entire shop rebuild.
-- Deferring this read-only response work must never bypass reward eligibility.
do $patch$
declare definition text;anchor text;replacement text;
begin
 definition:=pg_get_functiondef('public.bf_economy_state()'::regprocedure);
 if position('bf.defer_crate_state' in definition)=0 then
  anchor:=chr(10)||'begin'||chr(10);
  if length(definition)-length(replace(definition,anchor,''))<>length(anchor) then
   raise exception 'Inspect the current economy-state entry point before applying this migration';
  end if;
  replacement:=anchor||
   '  if coalesce(current_setting(''bf.defer_crate_state'',true),'''')=auth.uid()::text then'||chr(10)||
   '    return ''{}''::jsonb;'||chr(10)||'  end if;'||chr(10);
  execute replace(definition,anchor,replacement);
 end if;

 definition:=pg_get_functiondef('public.bf_open_crate_inventory(uuid,integer,text)'::regprocedure);
 if position('bf.defer_crate_state' in definition)=0 then
  if position('previous_setting text;' in definition)=0
    or position(' perform set_config(''bf.inventory_crate_open'',uid::text,true);' in definition)=0
    or position(' perform set_config(''bf.inventory_crate_open'',previous_setting,true);' in definition)=0 then
   raise exception 'Inspect the current inventory opening function before applying this migration';
  end if;
  definition:=replace(definition,'previous_setting text;','previous_setting text;previous_deferred_state text;');
  definition:=replace(definition,' perform set_config(''bf.inventory_crate_open'',uid::text,true);',
   ' previous_deferred_state:=coalesce(current_setting(''bf.defer_crate_state'',true),'''');'||chr(10)||
   ' perform set_config(''bf.defer_crate_state'',uid::text,true);'||chr(10)||
   ' perform set_config(''bf.inventory_crate_open'',uid::text,true);');
  definition:=replace(definition,' perform set_config(''bf.inventory_crate_open'',previous_setting,true);',
   ' perform set_config(''bf.inventory_crate_open'',previous_setting,true);'||chr(10)||
   ' perform set_config(''bf.defer_crate_state'',previous_deferred_state,true);');
  execute definition;
 end if;

 -- Preserve the retirement rule with one set-based lookup rather than invoking
 -- a security-definer SQL function separately for every owned card on every scan.
 definition:=pg_get_functiondef('public.bf_crate_candidates(uuid,text,boolean)'::regprocedure);
 anchor:='not public.bf_catalog_retired(c.discovery_identity)';
 replacement:='not exists(select 1 from public.bf_shared_defaults retired_art where retired_art.identity=c.discovery_identity and retired_art.retired)';
 if position(anchor in definition)>0 then
  execute replace(definition,anchor,replacement);
 elsif position(replacement in definition)=0 then
  raise exception 'Inspect current crate candidate retirement filtering before applying this migration';
 end if;

 -- Catalog names can exceed the player-card label's existing 40-character limit.
 -- Keep the catalog identity/species intact while storing a valid card label.
 definition:=pg_get_functiondef('public.bf_grant_crate_cards(uuid,text)'::regprocedure);
 anchor:='p_user, template.name, template.element';
 if position(anchor in definition)>0 then
  execute replace(definition,anchor,'p_user, left(template.name,40), template.element');
 elsif position('p_user, left(template.name,40), template.element' in definition)=0 then
  raise exception 'Inspect the current crate card grant before applying this migration';
 end if;
end $patch$;
notify pgrst,'reload schema';
commit;
