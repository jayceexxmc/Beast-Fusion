begin;

-- Keep normal, slot, and Max feeding on the same server-authoritative rate.
-- Integer division rounds fractional Max-feed XP down to whole Pet XP.
do $patch$
declare
  definition text;
  old_expression text :=
    'delta:=n::bigint*case when n>=20 then 26::bigint when n>=10 then 24::bigint when n>=5 then 22::bigint else 20::bigint end;';
  new_expression text :=
    'delta:=(n::bigint*(case when n>=20 then 26::bigint when n>=10 then 24::bigint when n>=5 then 22::bigint else 20::bigint end))/5;';
begin
  definition:=pg_get_functiondef('public.bf_care_action_pre_activities(text,jsonb)'::regprocedure);
  if strpos(definition,new_expression)>0 then
    null;
  elsif strpos(definition,old_expression)=0 then
    raise exception 'Unexpected Care Den feeding XP calculation';
  else
    execute replace(definition,old_expression,new_expression);
  end if;
end
$patch$;

notify pgrst,'reload schema';
commit;
