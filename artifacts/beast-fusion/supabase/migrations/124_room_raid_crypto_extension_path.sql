begin;

-- Supabase installs pgcrypto in the extensions schema. The raid RPC has a
-- restricted search_path, so the room-code generator must be schema-qualified.
do $patch$
declare body text;needle text;replacement text;occurrences integer;
begin
  body:=pg_get_functiondef('public.bf_room_raid_action(text,jsonb)'::regprocedure);
  needle:='gen_random_bytes(8)';
  occurrences:=(length(body)-length(replace(body,needle,'')))/length(needle);
  if occurrences<>2 then
    raise exception 'Expected two room-code random-byte calls, found %',occurrences;
  end if;
  replacement:='extensions.gen_random_bytes(8)';
  execute replace(body,needle,replacement);
end $patch$;

notify pgrst,'reload schema';
commit;
