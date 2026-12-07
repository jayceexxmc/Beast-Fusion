-- Keep exclusive card variants out of every Daily Spinner claim, including paid spins.
begin;
set local lock_timeout = '5s';

do $patch_daily_spinner$
declare
  definition text := pg_get_functiondef('public.bf_daily_spinner_claim(uuid)'::regprocedure);
  updated text;
  anchor text := 'and public.bf_variant_parent(v.parent_identity) is not null';
  replacement text :=
    'and not coalesce(v.exclusive,false)' || chr(10) ||
    '    and v.raid_event_id is null' || chr(10) ||
    '    and v.room_raid_template_id is null' || chr(10) ||
    '    and not coalesce(v.ranked_prize,false)' || chr(10) ||
    '    and not coalesce((' ||
      'select parent_defaults.exclusive ' ||
      'from public.bf_shared_defaults parent_defaults ' ||
      'where parent_defaults.identity=v.parent_identity' ||
    '),false)' || chr(10) ||
    anchor;
begin
  if position('and not coalesce(v.exclusive,false)' in definition) > 0 then
    if position('parent_defaults.exclusive' in definition) = 0 then
      raise exception 'Daily Spinner has a partial exclusive-variant filter';
    end if;
    return;
  end if;

  if position(anchor in definition) = 0 then
    raise exception 'Unexpected Daily Spinner variant query; refusing to patch';
  end if;

  updated := replace(definition, anchor, replacement);
  if updated = definition then
    raise exception 'Could not exclude exclusive variants from Daily Spinner rewards';
  end if;
  execute updated;
end
$patch_daily_spinner$;

notify pgrst, 'reload schema';
commit;
