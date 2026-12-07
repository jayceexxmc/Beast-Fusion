begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $patch$
declare
  v_definition text;
  v_updated text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef(
    'public.bf_roguelite_prepare_battle(uuid)'::regprocedure
  );

  if position('battle.status=''playing'' and battle.match_id is null' in v_definition)>0
    and position('battle.status in (''prepared'',''playing'')' in v_definition)>0 then
    return;
  elsif position('battle.status=''playing'' and battle.match_id is null' in v_definition)>0
    or position('battle.status in (''prepared'',''playing'')' in v_definition)>0 then
    raise exception 'Roguelite battle retry logic is only partially installed.';
  end if;

  v_old:=$old$if found and battle.status='playing' then$old$;
  v_new:=$new$if found and battle.status='playing' and battle.match_id is null then$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then
    raise exception 'Roguelite active-battle guard was not found exactly once.';
  end if;
  v_updated:=replace(v_definition,v_old,v_new);

  v_old:=$old$elsif found and battle.status='prepared' and battle.match_id is not null then$old$;
  v_new:=$new$elsif found and battle.status in ('prepared','playing') and battle.match_id is not null then$new$;
  v_count:=(length(v_updated)-length(replace(v_updated,v_old,'')))/length(v_old);
  if v_count<>1 then
    raise exception 'Roguelite prepared-battle retry branch was not found exactly once.';
  end if;
  v_updated:=replace(v_updated,v_old,v_new);

  execute v_updated;
end
$patch$;

notify pgrst,'reload schema';
commit;
