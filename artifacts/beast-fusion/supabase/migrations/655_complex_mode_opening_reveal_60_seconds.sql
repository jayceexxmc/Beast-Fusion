begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $migration$
declare
  v_definition text;
  v_old text:=$old$else interval '40 seconds'$old$;
  v_new text:=$new$else interval '60 seconds'$new$;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_complex_match_start(uuid,uuid,jsonb)'::regprocedure);
  if v_definition is null then
    raise exception 'The Complex Mode start function was not found.';
  end if;

  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count=1 then
    v_definition:=replace(v_definition,v_old,v_new);
  elsif v_count=0 and position(v_new in v_definition)>0 then
    return;
  else
    raise exception 'The expected standard Complex Mode reveal window was not found exactly once.';
  end if;

  execute v_definition;
end
$migration$;

do $verify$
declare
  v_definition text;
begin
  v_definition:=pg_get_functiondef('public.bf_complex_match_start(uuid,uuid,jsonb)'::regprocedure);
  if position('when roguelite_run_id is not null then interval ''5 minutes''' in v_definition)=0
    or position('else interval ''60 seconds''' in v_definition)=0 then
    raise exception 'Opening reveal windows are not five minutes for Roguelite and 60 seconds for standard Complex Mode.';
  end if;
end
$verify$;

notify pgrst,'reload schema';
commit;
