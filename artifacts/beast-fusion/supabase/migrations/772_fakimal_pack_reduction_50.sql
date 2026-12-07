begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

-- Serialize against every odds writer while adjusting the live baseline.
lock table public.bf_fakimal_pack_odds in access exclusive mode;

do $migration$
declare
  v_trigger text:=pg_get_functiondef('public.bf_fakimal_track_pack_purchase()'::regprocedure);
  v_buy text:=pg_get_functiondef('public.bf_buy_fakimal_pack(uuid,text)'::regprocedure);
  v_rogue text:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  v_old text;
begin
  -- The marker and all updates commit atomically. Reapplying cannot multiply
  -- progress again, including progress earned after the first application.
  if strpos(v_trigger,'fakimal_pack_step_50_772')>0 then return; end if;

  v_old:=$old$bf_fakimal_reduce_odds(new.user_id,'main:'||new.request_id::text,10*new.quantity)$old$;
  if (length(v_trigger)-length(replace(v_trigger,v_old,'')))/length(v_old)<>1 then
    raise exception 'Ordinary pack odds hook changed; inspect before upgrading.';
  end if;
  v_trigger:=replace(v_trigger,v_old,
    $new$bf_fakimal_reduce_odds(new.user_id,'main:'||new.request_id::text,50*new.quantity) /* fakimal_pack_step_50_772 */$new$);

  v_old:='case when p_currency=''rp'' then 100 else 10 end';
  if (length(v_buy)-length(replace(v_buy,v_old,'')))/length(v_old)<>1 then
    raise exception 'Fakimal pack odds hook changed; inspect before upgrading.';
  end if;
  v_buy:=replace(v_buy,v_old,'case when p_currency=''rp'' then 100 else 50 end');

  v_old:=$old$bf_fakimal_reduce_odds(uid,'rogue:'||p_request::text,10)$old$;
  if (length(v_rogue)-length(replace(v_rogue,v_old,'')))/length(v_old)<>1 then
    raise exception 'Rogue Run pack odds hook changed; inspect before upgrading.';
  end if;
  v_rogue:=replace(v_rogue,v_old,
    $new$bf_fakimal_reduce_odds(uid,'rogue:'||p_request::text,50)$new$);

  execute v_trigger;
  execute v_buy;
  execute v_rogue;

  -- Multiply only currently earned progress, not lifetime events: a past 1/1
  -- win resets the baseline. Preserve historical purchase/roll receipts.
  -- Record the extra four shares as one auditable event per improved player.
  with adjusted as (
    update public.bf_fakimal_pack_odds
      set denominator=greatest(1,7777-(7777-denominator)*5),
          updated_at=clock_timestamp()
      where denominator<7777
      returning user_id
  )
  insert into public.bf_fakimal_odds_events(user_id,event_key,reduction)
    select a.user_id,'rebalance:pack-step-50:772',
      4*(7777-o.denominator)
    from adjusted a
    join public.bf_fakimal_pack_odds o using(user_id);
end
$migration$;

notify pgrst,'reload schema';
commit;
