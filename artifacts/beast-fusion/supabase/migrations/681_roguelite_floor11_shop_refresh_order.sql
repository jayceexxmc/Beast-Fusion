begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  if strpos(v_definition,'shop=public.bf_roguelite_refresh_shop(id),updated_at=clock_timestamp()')=0 then
    v_old:=$old$update public.bf_complex_roguelite_runs set
        level=11,status='active',pending_battle=null,event=null,
        shop=public.bf_roguelite_refresh_shop(id),
        last_result=jsonb_set(coalesce(last_result,'{}'::jsonb),'{summary}',
          to_jsonb(coalesce(last_result->>'summary','Defeat.')
            ||' The Floor 10 Boss was skipped; continue at Floor 11.'),true),
        updated_at=clock_timestamp()
      where id=r.id;$old$;
    v_new:=$new$update public.bf_complex_roguelite_runs set
        level=11,status='active',pending_battle=null,event=null,
        last_result=jsonb_set(coalesce(last_result,'{}'::jsonb),'{summary}',
          to_jsonb(coalesce(last_result->>'summary','Defeat.')
            ||' The Floor 10 Boss was skipped; continue at Floor 11.'),true),
        updated_at=clock_timestamp()
      where id=r.id;
      update public.bf_complex_roguelite_runs set
        shop=public.bf_roguelite_refresh_shop(id),updated_at=clock_timestamp()
      where id=r.id;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Floor 10 Boss skip action changed; refusing to refresh the shop before advancing the level.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$patch$;

commit;
