begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $migration$
declare
  target record;
  body text;
  updated text;
  condition_count integer;
  function_count integer:=0;
  total_conditions integer:=0;
  snapshot_signature regprocedure:='public.bf_care_decathlon_card_snapshot(uuid)'::regprocedure;
begin
  for target in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname like 'bf_care_%' and p.prokind='f'
  loop
    body:=pg_get_functiondef(target.oid);
    select count(*) into condition_count
    from regexp_matches(
      body,
      $pattern$category[[:space:]]+in[[:space:]]*\([[:space:]]*'Animal'[[:space:]]*,[[:space:]]*'Fusion'[[:space:]]*\)$pattern$,
      'gi'
    );
    if condition_count=0 then continue; end if;

    updated:=regexp_replace(
      body,
      $pattern$category[[:space:]]+in[[:space:]]*\([[:space:]]*'Animal'[[:space:]]*,[[:space:]]*'Fusion'[[:space:]]*\)$pattern$,
      $replacement$category in('Animal','Fusion','Fakimal')$replacement$,
      'gi'
    );
    if updated=body then raise exception 'Could not extend Care Den eligibility in %',target.oid::regprocedure; end if;
    execute updated||';';
    function_count:=function_count+1;
    total_conditions:=total_conditions+condition_count;
  end loop;

  if function_count<9 or total_conditions<11 then
    raise exception 'Expected current Care Den pet eligibility checks, found % checks in % functions',
      total_conditions,function_count;
  end if;

  body:=pg_get_functiondef(snapshot_signature);
  select count(*) into condition_count
  from regexp_matches(body,$pattern$c\.category[[:space:]]*=[[:space:]]*'Animal'$pattern$,'gi');
  if condition_count<3 then
    raise exception 'Expected Decathlon Animal snapshot fields, found %',condition_count;
  end if;
  updated:=regexp_replace(
    body,
    $pattern$c\.category[[:space:]]*=[[:space:]]*'Animal'$pattern$,
    $replacement$c.category in('Animal','Fakimal')$replacement$,
    'gi'
  );
  if updated=body then raise exception 'Could not include Fakimal details in Decathlon card snapshots'; end if;
  execute updated||';';
end
$migration$;

notify pgrst,'reload schema';
commit;
