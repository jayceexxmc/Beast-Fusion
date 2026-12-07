begin;

do $patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_prepare_battle(uuid)'::regprocedure);

  v_old:=$old$is_boss:=r.level%50=0;$old$;
  v_new:=$new$is_boss:=r.level%10=0;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Roguelite Boss cadence anchor was not found exactly once.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$v_boss_number:=((r.level/50-1)%20)+1;$old$;
  v_new:=$new$v_boss_number:=((r.level/10-1)%20)+1;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Roguelite Boss rotation anchor was not found exactly once.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$limit greatest(1,least(50,r.level/50))$old$;
  v_new:=$new$limit greatest(1,least(50,r.level/10))$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Roguelite scheduled Boss curse scaling anchor was not found exactly once.'; end if;
  execute replace(v_definition,v_old,v_new);

  v_definition:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  v_old:=$old$limit greatest(1,least(50,r.level/50))$old$;
  v_new:=$new$limit greatest(1,least(50,r.level/10))$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Roguelite optional Boss curse scaling anchor was not found exactly once.'; end if;
  execute replace(v_definition,v_old,v_new);
end
$patch$;

notify pgrst, 'reload schema';
commit;
