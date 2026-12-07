begin;
set local lock_timeout = '5s';

do $peggle_shot$
declare
  definition text;
begin
  definition := pg_get_functiondef(
    'public.bf_peggle_apply_shot(uuid,uuid,text,integer,double precision,jsonb)'::regprocedure
  );

  if position('id>88)' in definition) > 0
    and position('cardinality(cleared_now)>88' in definition) > 0 then
    return;
  end if;

  if position('id>56)' in definition) = 0
    or position('cardinality(cleared_now)>56' in definition) = 0 then
    raise exception 'Unexpected Beast Peggle shot validator; connected peg ID limit was not updated';
  end if;

  definition := replace(definition, 'id>56)', 'id>88)');
  definition := replace(definition, 'cardinality(cleared_now)>56', 'cardinality(cleared_now)>88');
  execute definition;
end
$peggle_shot$;

notify pgrst, 'reload schema';
commit;
