begin;
set local lock_timeout='5s';

-- Keep the server-owned online deadline aligned with the 12-second client and
-- offline countdown. Rewrite only the current function bodies and fail closed
-- if their expected definitions have changed.
do $migration$
declare function_definition text;
begin
 select pg_get_functiondef('public.bf_animal_quiz_make_question(uuid,boolean)'::regprocedure)
  into function_definition;
 if position('interval ''7 seconds''' in function_definition)=0 then
  raise exception 'Expected seven-second deadline in bf_animal_quiz_make_question';
 end if;
 execute replace(function_definition,'interval ''7 seconds''','interval ''12 seconds''');

 select pg_get_functiondef('public.bf_animal_quiz_resume(uuid)'::regprocedure)
  into function_definition;
 if position('interval ''7 seconds''' in function_definition)=0 then
  raise exception 'Expected seven-second deadline in bf_animal_quiz_resume';
 end if;
 execute replace(function_definition,'interval ''7 seconds''','interval ''12 seconds''');

 select pg_get_functiondef('public.bf_animal_quiz_answer(uuid,uuid,uuid)'::regprocedure)
  into function_definition;
 if position('The seven-second timer has not expired yet' in function_definition)=0 then
  raise exception 'Expected seven-second timer message in bf_animal_quiz_answer';
 end if;
 execute replace(function_definition,
  'The seven-second timer has not expired yet',
  'The twelve-second timer has not expired yet');
end
$migration$;

notify pgrst,'reload schema';
commit;
