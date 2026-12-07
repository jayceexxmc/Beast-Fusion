begin;

-- Keep the server-side balance gate in sync with the reduced 8x minimum.
do $$
declare
  definition text;
  old_condition text := 'balance>=1000';
  new_condition text := 'balance>=500';
  old_amount text := '1,000 coins';
  new_amount text := '500 coins';
  occurrences integer;
begin
  definition := pg_get_functiondef('public.bf_mini_lobby(text,jsonb)'::regprocedure);
  occurrences := (length(definition)-length(replace(definition,old_condition,'')))/length(old_condition);
  if occurrences <> 3 then
    raise exception 'Expected 3 8x balance checks in bf_mini_lobby; found %', occurrences;
  end if;
  occurrences := (length(definition)-length(replace(definition,old_amount,'')))/length(old_amount);
  if occurrences <> 3 then
    raise exception 'Expected 3 8x balance messages in bf_mini_lobby; found %', occurrences;
  end if;
  definition := replace(definition,old_condition,new_condition);
  definition := replace(definition,old_amount,new_amount);
  if position(old_condition in definition)>0 or position(old_amount in definition)>0 then
    raise exception 'Old 8x minimum remains in bf_mini_lobby';
  end if;
  execute definition;

  definition := pg_get_functiondef('public.bf_mini_quick_start(uuid,boolean)'::regprocedure);
  occurrences := (length(definition)-length(replace(definition,old_condition,'')))/length(old_condition);
  if occurrences <> 1 then
    raise exception 'Expected 1 8x balance check in bf_mini_quick_start; found %', occurrences;
  end if;
  definition := replace(definition,old_condition,new_condition);
  if position(old_condition in definition)>0 then
    raise exception 'Old 8x minimum remains in bf_mini_quick_start';
  end if;
  execute definition;
end;
$$;

notify pgrst,'reload schema';
commit;
