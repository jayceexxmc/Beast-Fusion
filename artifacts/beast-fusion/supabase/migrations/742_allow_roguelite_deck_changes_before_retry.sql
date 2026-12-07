begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef(
    'public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure
  );

  if position(
    'p_action not in (' || quote_literal('forfeit_run') || ',' ||
      quote_literal('create_deck') || ',' || quote_literal('edit_deck') || ',' ||
      quote_literal('set_main_deck') || ')'
    in v_definition
  )>0 then
    return;
  end if;

  v_old:=$old$if r.status='awaiting_life' and p_action not in ('forfeit_run','create_deck')$old$;
  v_new:=$new$if r.status='awaiting_life' and p_action not in ('forfeit_run','create_deck','edit_deck','set_main_deck')$new$;

  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then
    raise exception 'Could not safely allow deck selection before a Roguelite retry.';
  end if;

  v_definition:=replace(v_definition,v_old,v_new);
  execute v_definition;
end
$patch$;

notify pgrst,'reload schema';
commit;
