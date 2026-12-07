begin;

do $migration$
declare
  function_definition text;
  old_expression text := $old$bucket_phase=mod((p_result->>'bucket_phase')::double precision,6.283185307179586),$old$;
  fixed_expression text := $fixed$bucket_phase=mod((p_result->>'bucket_phase')::numeric,6.283185307179586::numeric)::double precision,$fixed$;
begin
  function_definition := pg_get_functiondef(
    'public.bf_peggle_apply_shot(uuid,uuid,text,integer,double precision,jsonb)'::regprocedure
  );

  if position(old_expression in function_definition) > 0 then
    function_definition := replace(function_definition, old_expression, fixed_expression);
    execute function_definition;
  elsif position(fixed_expression in function_definition) = 0 then
    raise exception 'Expected Beast Peggle bucket phase update was not found; refusing to rewrite the live function';
  end if;

  if position(old_expression in pg_get_functiondef(
    'public.bf_peggle_apply_shot(uuid,uuid,text,integer,double precision,jsonb)'::regprocedure
  )) > 0 then
    raise exception 'Beast Peggle bucket phase still uses an unsupported floating-point mod overload';
  end if;
end;
$migration$;

notify pgrst, 'reload schema';

commit;
