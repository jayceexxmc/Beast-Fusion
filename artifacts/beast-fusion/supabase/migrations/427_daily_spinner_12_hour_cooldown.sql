begin;
set local lock_timeout='5s';

do $migration$
declare
  definition text;
  six_count integer;
  twelve_count integer;
begin
  definition:=pg_get_functiondef('public.bf_daily_spinner_state()'::regprocedure);
  six_count:=(length(definition)-length(replace(definition,'interval ''6 hours''','')))
    /length('interval ''6 hours''');
  twelve_count:=(length(definition)-length(replace(definition,'interval ''12 hours''','')))
    /length('interval ''12 hours''');
  if six_count=1 and twelve_count=0 then
    definition:=replace(definition,'interval ''6 hours''','interval ''12 hours''');
    execute definition;
  elsif twelve_count=1 and six_count=0 then
    null;
  else
    raise exception 'Unexpected Daily Spinner state cooldown definition';
  end if;

  definition:=pg_get_functiondef('public.bf_daily_spinner_claim(uuid)'::regprocedure);
  six_count:=(length(definition)-length(replace(definition,'interval ''6 hours''','')))
    /length('interval ''6 hours''');
  twelve_count:=(length(definition)-length(replace(definition,'interval ''12 hours''','')))
    /length('interval ''12 hours''');
  if six_count=3 and twelve_count=0
    and position('six-hour Daily Spinner' in definition)>0 then
    definition:=replace(definition,'interval ''6 hours''','interval ''12 hours''');
    definition:=replace(definition,'six-hour Daily Spinner','12-hour Daily Spinner');
    execute definition;
  elsif twelve_count=3 and six_count=0
    and position('12-hour Daily Spinner' in definition)>0 then
    null;
  else
    raise exception 'Unexpected Daily Spinner claim cooldown definition';
  end if;
end
$migration$;

commit;
