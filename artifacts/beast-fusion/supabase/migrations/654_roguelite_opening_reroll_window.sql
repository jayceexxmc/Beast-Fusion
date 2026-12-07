begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $migration$
declare
  v_definition text;
  v_old text:=$old$reveal_deadline_at = clock_timestamp() + interval '40 seconds',$old$;
  v_new text:=$new$reveal_deadline_at = clock_timestamp() + case
        when roguelite_run_id is not null then interval '5 minutes'
        else interval '40 seconds'
      end,$new$;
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
    raise exception 'The expected opening-reveal deadline was not found exactly once.';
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
    or position('else interval ''40 seconds''' in v_definition)=0 then
    raise exception 'Roguelite reroll window did not install while preserving the standard timer.';
  end if;
end
$verify$;

notify pgrst,'reload schema';
commit;
