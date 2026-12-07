begin;

do $migration$
declare
  definition text:=pg_get_functiondef(
    'public.bf_trophy_wars_apply_attack_without_forest_bear(jsonb,text,text,text)'::regprocedure
  );
  old_text text:=$old$attacker_outcome='hit' and target_outcome not in ('protect','counter')$old$;
  new_text text:=$new$attacker_outcome='hit' and coalesce(target_outcome,'') not in ('protect','counter')$new$;
  occurrences integer;
begin
  occurrences:=(length(definition)-length(replace(definition,old_text,'')))/length(old_text);
  if occurrences<>1 then
    raise exception 'Expected one unblocked Trophy Wars attack-damage condition, found %.',occurrences;
  end if;
  definition:=replace(definition,old_text,new_text);
  execute definition;
end
$migration$;

commit;
