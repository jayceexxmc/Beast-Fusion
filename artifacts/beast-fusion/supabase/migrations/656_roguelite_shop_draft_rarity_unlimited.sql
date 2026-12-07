begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $patch$
declare
  v_definition text;
  v_cap text:=$old$where rarity_position<=5$old$;
  v_no_cap text:=$new$where true$new$;
  v_old_error text:=$old$It needs no more than five cards of each rarity.$old$;
  v_new_error text:=$new$It needs 16 eligible new cards.$new$;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  if v_definition is null then
    raise exception 'The Roguelite shop action function was not found.';
  end if;

  v_count:=(length(v_definition)-length(replace(v_definition,v_cap,'')))/length(v_cap);
  if v_count=1 then
    v_definition:=replace(v_definition,v_cap,v_no_cap);
  elsif v_count=0 and position(v_no_cap in v_definition)>0 then
    null;
  else
    raise exception 'The shop Draft Pack rarity cap was not found exactly once.';
  end if;

  v_count:=(length(v_definition)-length(replace(v_definition,v_old_error,'')))/length(v_old_error);
  if v_count=1 then
    v_definition:=replace(v_definition,v_old_error,v_new_error);
  elsif v_count=0 and position(v_new_error in v_definition)>0 then
    null;
  else
    raise exception 'The outdated shop Draft Pack error text was not found exactly once.';
  end if;

  execute v_definition;
end
$patch$;

do $verify$
declare
  v_definition text;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  if position('where rarity_position<=5' in v_definition)>0
    or position('needs no more than five cards of each rarity' in v_definition)>0
    or position('where true' in v_definition)=0
    or position('It needs 16 eligible new cards.' in v_definition)=0 then
    raise exception 'The purchased Draft Pack still has an obsolete rarity cap.';
  end if;
end
$verify$;

notify pgrst,'reload schema';
commit;
