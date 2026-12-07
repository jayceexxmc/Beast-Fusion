begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $fix_rogues_fortune_json_path$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite settlement function was not found.';
  end if;

  v_old:=$old$coalesce((m.state#>>'{roguelite,unusedPlayActionsByPlayer,'||r.user_id::text||'}')::integer,0)$old$;
  v_new:=$new$coalesce((m.state #>> array['roguelite','unusedPlayActionsByPlayer',r.user_id::text])::integer,0)$new$;

  if strpos(v_definition,v_new)=0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not find the malformed Rogue''s Fortune settlement JSON path exactly once.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$fix_rogues_fortune_json_path$;

notify pgrst, 'reload schema';
commit;
