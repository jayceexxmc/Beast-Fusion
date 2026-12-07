begin;

do $migration$
declare
  definition text:=pg_get_functiondef(
    'public.bf_trophy_wars_apply_attack_without_forest_bear(jsonb,text,text,text)'::regprocedure
  );
  old_text text:='if distance=1 then';
  new_text text:='if distance=1 or (distance=2 and attacker->>''class''=''ranger'' and target->>''class''=''ranger'') then';
  occurrences integer;
begin
  occurrences:=(length(definition)-length(replace(definition,old_text,'')))/length(old_text);
  if occurrences<>1 then
    raise exception 'Expected one defender-roll range condition in the Trophy Wars attack routine, found %.',occurrences;
  end if;
  definition:=replace(definition,old_text,new_text);
  execute definition;
end
$migration$;

commit;
