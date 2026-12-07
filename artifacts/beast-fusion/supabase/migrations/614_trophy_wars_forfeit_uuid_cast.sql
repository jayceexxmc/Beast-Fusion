begin;

do $$
declare
  definition text:=pg_get_functiondef(
    'public.bf_trophy_wars_coop_action(uuid,uuid,text,jsonb)'::regprocedure
  );
  old_text text:='coalesce(match_row.co_op_left_user_id,uid::text)';
  new_text text:='coalesce(match_row.co_op_left_user_id,uid)::text';
  occurrences integer;
begin
  if position(old_text in definition)=0 then
    if position(new_text in definition)>0 then return; end if;
    raise exception 'The co-op forfeit assignment was not found';
  end if;
  occurrences:=(length(definition)-length(replace(definition,old_text,'')))/length(old_text);
  if occurrences<>1 then
    raise exception 'Expected one co-op forfeit UUID cast, found %',occurrences;
  end if;
  execute replace(definition,old_text,new_text);
end
$$;

notify pgrst,'reload schema';
commit;
