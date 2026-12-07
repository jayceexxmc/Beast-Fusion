do $test$
declare
  v_settlement text;
begin
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into v_settlement;
  if strpos(v_settlement,'m.state #>> array[''roguelite'',''unusedPlayActionsByPlayer'',r.user_id::text]')=0
    or strpos(v_settlement,'m.state#>>''{roguelite,unusedPlayActionsByPlayer,''||r.user_id::text||''}''')>0 then
    raise exception 'Roguelite settlement still has an invalid dynamic JSON path.';
  end if;
end
$test$;
