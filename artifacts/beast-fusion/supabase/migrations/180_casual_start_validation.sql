begin;
-- Compatibility repair for the already-approved diverse casual objectives:
-- the authoritative schedule generator can now return exact Power targets.
do $migration$
declare definition text; old_text text; new_text text;
begin
  definition:=pg_get_functiondef('public.bf_solo_start(text,text,uuid,jsonb)'::regprocedure);
  old_text:='coalesce(v_challenge->>''rank'', '''') not in (''Highest'', ''Lowest'')';
  new_text:='coalesce(v_challenge->>''rank'', '''') not in (''Highest'', ''Lowest'', ''Range'')';
  if position(new_text in definition)>0 then return;end if;
  if position(old_text in definition)=0 then raise exception 'Inspect the current solo start validator before applying';end if;
  execute replace(definition,old_text,new_text);
end $migration$;
notify pgrst,'reload schema';
commit;
