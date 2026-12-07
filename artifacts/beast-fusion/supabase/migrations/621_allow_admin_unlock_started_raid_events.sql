begin;

do $migration$
declare
  definition text;
  anchor text;
  replacement text;
begin
  definition := pg_get_functiondef('public.bf_raid_freeze()'::regprocedure);
  anchor := 'if old.status<>''draft'' and clock_timestamp()>=old.starts_at then';
  replacement := 'if old.status<>''draft'' and clock_timestamp()>=old.starts_at and not (public.bf_is_admin() and current_setting(''bf.raid_config_event'',true)=old.id::text) then';
  if strpos(definition, anchor) = 0
    or length(definition) - length(replace(definition, anchor, '')) <> length(anchor) then
    raise exception 'World Raid freeze trigger changed; review before enabling admin edits';
  end if;
  execute replace(definition, anchor, replacement);

  definition := pg_get_functiondef('public.bf_raid_variant_guard()'::regprocedure);
  anchor := 'if e.status<>''draft'' and clock_timestamp()>=e.starts_at and' || chr(10) ||
    '   (new.label,new.image_path,new.active,new.parent_identity) is distinct from (old.label,old.image_path,old.active,old.parent_identity) then';
  replacement := 'if e.status<>''draft'' and clock_timestamp()>=e.starts_at and not (public.bf_is_admin() and current_setting(''bf.raid_config_event'',true)=e.id::text) and' || chr(10) ||
    '   (new.label,new.image_path,new.active,new.parent_identity) is distinct from (old.label,old.image_path,old.active,old.parent_identity) then';
  if strpos(definition, anchor) = 0
    or length(definition) - length(replace(definition, anchor, '')) <> length(anchor) then
    raise exception 'World Raid prize freeze guard changed; review before enabling admin edits';
  end if;
  execute replace(definition, anchor, replacement);

  definition := pg_get_functiondef('public.bf_admin_raid_save(jsonb)'::regprocedure);
  anchor := ' update public.bf_raid_events set calendar_timezone=''America/New_York'',starts_at=w,';
  replacement := ' if force_unlock then perform set_config(''bf.raid_config_event'',e.id::text,true);end if;' || chr(10) || anchor;
  if strpos(definition, anchor) = 0
    or length(definition) - length(replace(definition, anchor, '')) <> length(anchor) then
    raise exception 'World Raid save update changed; review before enabling admin edits';
  end if;
  definition := replace(definition, anchor, replacement);

  anchor := ' result:=jsonb_build_object(''id'',e.id);';
  replacement := ' if force_unlock then perform set_config(''bf.raid_config_event'',old_context,true);end if;' || chr(10) || anchor;
  if strpos(definition, anchor) = 0
    or length(definition) - length(replace(definition, anchor, '')) <> length(anchor) then
    raise exception 'World Raid save receipt changed; review before restoring admin edit context';
  end if;
  execute replace(definition, anchor, replacement);
end
$migration$;

notify pgrst, 'reload schema';
commit;
