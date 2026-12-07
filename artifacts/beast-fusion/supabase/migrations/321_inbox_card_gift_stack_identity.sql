begin;
set local lock_timeout='5s';

-- A shared card gift must update only the matching non-variant card stack.
-- Otherwise a standalone variant may be selected and bypass the 99-copy limit
-- on the player's regular card.
do $patch$
declare
  definition text;
  old_text text;
  new_text text;
  occurrences integer;
begin
  definition:=pg_get_functiondef('public.bf_inbox_claim(uuid)'::regprocedure);
  old_text:='select * into c from public.cards where owner_id=uid and source_catalog_id=(g->>''key'')::uuid'
    ||chr(10)||'    and is_golden=(coalesce(g->>''finish'',''standard'')=''golden'')'
    ||chr(10)||'    and is_monochrome=(coalesce(g->>''finish'',''standard'')=''monochrome'')';
  new_text:='select * into c from public.cards where owner_id=uid and source_catalog_id=(g->>''key'')::uuid'
    ||chr(10)||'    and standalone_variant_id is null'
    ||chr(10)||'    and is_golden=(coalesce(g->>''finish'',''standard'')=''golden'')'
    ||chr(10)||'    and is_monochrome=(coalesce(g->>''finish'',''standard'')=''monochrome'')';
  occurrences:=(length(definition)-length(replace(definition,old_text,'')))/length(old_text);
  if occurrences<>1 then
    raise exception 'Could not isolate the shared-card lookup in bf_inbox_claim';
  end if;
  execute replace(definition,old_text,new_text);
end
$patch$;

notify pgrst, 'reload schema';
commit;
