begin;
set local lock_timeout='5s';

do $animal_quiz_question_pool_recovery$
declare
  definition text;
  make_question_definition text;
  replacement text;
  loop_start integer;
  loop_end_offset integer;
  loop_end integer;
begin
  definition:=pg_get_functiondef(
    'public.bf_animal_quiz_offline_extend(uuid,uuid,integer)'::regprocedure
  );
  if position('insufficient_pool' in definition)>0 then
    return;
  end if;

  make_question_definition:=pg_get_functiondef(
    'public.bf_animal_quiz_make_question(uuid,boolean)'::regprocedure
  );
  if position('Not enough active animal cards to build a four-choice question'
      in make_question_definition)=0 then
    raise exception 'The current quiz question generator no longer reports an insufficient pool';
  end if;

  if position('p_after_count=current_count' in definition)=0
    or position('i integer;' in definition)=0 then
    raise exception 'The current offline quiz extension has an unexpected definition';
  end if;

  loop_start:=position('for i in 1..20 loop' in definition);
  if loop_start=0 then
    raise exception 'Could not locate the quiz question batch loop';
  end if;
  loop_end_offset:=position('end loop;' in substring(definition from loop_start));
  if loop_end_offset=0 then
    raise exception 'Could not locate the end of the quiz question batch loop';
  end if;
  loop_end:=loop_start+loop_end_offset-1;

  replacement:=
    'begin'||chr(10)||
    '  for i in 1..20 loop'||chr(10)||
    '    perform public.bf_animal_quiz_make_question(s.run_id,false);'||chr(10)||
    '  end loop;'||chr(10)||
    'exception when raise_exception then'||chr(10)||
    '  get stacked diagnostics error_message = message_text;'||chr(10)||
    '  if error_message = ''Not enough active animal cards to build a four-choice question'' then'||chr(10)||
    '    return jsonb_build_object(''status'', ''insufficient_pool'');'||chr(10)||
    '  end if;'||chr(10)||
    '  raise;'||chr(10)||
    'end;';

  definition:=
    substring(definition from 1 for loop_start-1)
    ||replacement
    ||substring(definition from loop_end+length('end loop;'));
  definition:=replace(
    definition,
    'i integer;',
    'i integer;'||chr(10)||'  error_message text;'
  );

  execute definition;
end
$animal_quiz_question_pool_recovery$;

notify pgrst,'reload schema';
commit;
