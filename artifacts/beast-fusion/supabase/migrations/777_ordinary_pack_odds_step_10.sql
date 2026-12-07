begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

-- Only future ordinary-pack earnings change. Preserve all saved player progress,
-- Fakimal paid-pack reductions (50), and earned RP Fakimal claims (100).
do $migration$
declare v_definition text; v_old text; v_new text;
begin
  select pg_get_functiondef('public.bf_fakimal_track_pack_purchase()'::regprocedure) into v_definition;
  v_old:=$old$bf_fakimal_reduce_odds(new.user_id,'main:'||new.request_id::text,50*new.quantity) /* fakimal_pack_step_50_772 */$old$;
  -- Retain the historical backfill marker so replaying that migration cannot
  -- multiply player progress a second time after this forward-only rate change.
  v_new:=$new$bf_fakimal_reduce_odds(new.user_id,'main:'||new.request_id::text,10*new.quantity) /* fakimal_pack_step_50_772 */ /* ordinary_pack_step_10 */$new$;
  if position(v_new in v_definition)=0 then
    if (length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old)<>1 then
      raise exception 'Ordinary pack odds hook changed; inspect before updating.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;

  select pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure) into v_definition;
  v_old:=$old$bf_fakimal_reduce_odds(uid,'rogue:'||p_request::text,50)$old$;
  v_new:=$new$bf_fakimal_reduce_odds(uid,'rogue:'||p_request::text,10) /* ordinary_pack_step_10 */$new$;
  if position(v_new in v_definition)=0 then
    if (length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old)<>1 then
      raise exception 'Rogue ordinary pack odds hook changed; inspect before updating.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$migration$;
notify pgrst,'reload schema';
commit;
