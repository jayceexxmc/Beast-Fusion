begin;

do $$
declare
  definition text;
  old text;
  replacement text;
begin
  definition := pg_get_functiondef('public.bf_admin_raid_save(jsonb)'::regprocedure);

  old := 'pub boolean;';
  replacement := 'pub boolean;force_unlock boolean;';
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected World Raid save declaration; review before unlocking events';
  end if;
  definition := replace(definition, old, replacement);

  old := 'pub:=coalesce((p_payload->>''publish'')::boolean,false);';
  replacement := old || chr(10) ||
    ' force_unlock:=coalesce((p_payload->>''unlock_locked'')::boolean,false);' || chr(10) ||
    ' if force_unlock and nullif(p_payload->>''id'','''') is null then raise exception ''Only an existing raid event can be unlocked'';end if;';
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected World Raid publish handling; review before unlocking events';
  end if;
  definition := replace(definition, old, replacement);

  old := 'or' || chr(10) ||
    '  w<date_trunc(''week'',clock_timestamp() at time zone ''America/New_York'') at time zone ''America/New_York'' then';
  replacement := 'or' || chr(10) ||
    '  (w<date_trunc(''week'',clock_timestamp() at time zone ''America/New_York'') at time zone ''America/New_York'' and not force_unlock) then';
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected World Raid date validation; review before unlocking events';
  end if;
  definition := replace(definition, old, replacement);

  old := 'if e.status<>''draft'' and clock_timestamp()>=e.starts_at then raise exception ''Started raid configuration is frozen'';end if;';
  replacement := 'if force_unlock and not (e.status=''settled'' or (e.status=''published'' and clock_timestamp()>=e.starts_at)) then raise exception ''Only a started or settled raid event can be unlocked'';end if;' || chr(10) ||
    '  if e.status<>''draft'' and clock_timestamp()>=e.starts_at and not force_unlock then raise exception ''Started raid configuration is frozen'';end if;';
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected World Raid lock check; review before unlocking events';
  end if;
  definition := replace(definition, old, replacement);

  old := 'boosted_element=nullif(p_payload->>''boosted_element'',''''),status=case when pub then ''published'' else ''draft'' end,' || chr(10) ||
    '  last_tick_at=case when pub then greatest(w,least(w+interval ''7 days'',date_trunc(''hour'',clock_timestamp()))) else w end where id=e.id;';
  replacement := 'boosted_element=nullif(p_payload->>''boosted_element'',''''),' || chr(10) ||
    '  status=case when force_unlock then e.status when pub then ''published'' else ''draft'' end,' || chr(10) ||
    '  last_tick_at=case when force_unlock and e.status=''settled'' then e.last_tick_at' || chr(10) ||
    '   when force_unlock and e.status=''published'' then greatest(w,least(w+interval ''7 days'',date_trunc(''hour'',clock_timestamp())))' || chr(10) ||
    '   when pub then greatest(w,least(w+interval ''7 days'',date_trunc(''hour'',clock_timestamp()))) else w end where id=e.id;';
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected World Raid update clause; review before unlocking events';
  end if;
  definition := replace(definition, old, replacement);

  execute definition;
end $$;

commit;
