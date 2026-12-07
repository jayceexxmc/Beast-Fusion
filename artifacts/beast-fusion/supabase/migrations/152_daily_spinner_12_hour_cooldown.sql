begin;

do $migration$
declare
  definition text;
  old_count integer;
begin
  definition:=pg_get_functiondef('public.bf_daily_spinner_state()'::regprocedure);
  old_count:=(length(definition)-length(replace(definition,'interval ''6 hours''','')))
    /length('interval ''6 hours''');
  if old_count=1 then
    definition:=replace(definition,'interval ''6 hours''','interval ''12 hours''');
    execute definition;
  elsif old_count=0 and position('interval ''12 hours''' in definition)>0 then
    null;
  else
    raise exception 'Unexpected Daily Spinner state cooldown definition';
  end if;

  definition:=pg_get_functiondef('public.bf_daily_spinner_claim(uuid)'::regprocedure);
  old_count:=(length(definition)-length(replace(definition,'interval ''6 hours''','')))
    /length('interval ''6 hours''');
  if old_count=3 then
    definition:=replace(definition,'interval ''6 hours''','interval ''12 hours''');
    definition:=replace(definition,'six-hour Daily Spinner','12-hour Daily Spinner');
    execute definition;
  elsif old_count=0
    and position('interval ''12 hours''' in definition)>0
    and position('12-hour Daily Spinner' in definition)>0 then
    null;
  else
    raise exception 'Unexpected Daily Spinner claim cooldown definition';
  end if;
end
$migration$;

commit;
