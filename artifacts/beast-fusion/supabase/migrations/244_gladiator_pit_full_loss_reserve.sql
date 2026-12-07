begin;

alter table public.bf_gladiator_bets
  add column if not exists profit_at_risk integer not null default 0
  check (profit_at_risk >= 0);

do $patch$
declare
  src text;
  old text;
  new text;
begin
  src := pg_get_functiondef('public.bf_gladiator_action(text,jsonb)'::regprocedure);

  old := '        bal bigint;profit_milli integer;result_value jsonb;wallet_event text;target_bet_id uuid;';
  new := '        bal bigint;profit_milli integer;profit_amount integer;loss_amount integer;result_value jsonb;wallet_event text;target_bet_id uuid;';
  if position(old in src) = 0 then raise exception 'Could not find Gladiator action variable declaration'; end if;
  src := replace(src, old, new);

  old := $old$  if identity=f.fighter_a->>'identity' then profit_milli:=f.profit_a_milli;else profit_milli:=f.profit_b_milli;end if;$old$;
  new := $new$  if identity=f.fighter_a->>'identity' then profit_milli:=f.profit_a_milli;else profit_milli:=f.profit_b_milli;end if;
  profit_amount:=floor(wager*profit_milli::numeric/1000)::integer;
  loss_amount:=wager+profit_amount;$new$;
  if position(old in src) = 0 then raise exception 'Could not find Gladiator bet odds calculation'; end if;
  src := replace(src, old, new);

  old := $old$  if bal<wager then raise exception 'Not enough coins for that bet';end if;$old$;
  new := $new$  if bal<loss_amount then raise exception 'Not enough coins to cover the wager and potential loss of % coins',loss_amount;end if;$new$;
  if position(old in src) = 0 then raise exception 'Could not find Gladiator bet balance check'; end if;
  src := replace(src, old, new);

  old := $old$  insert into public.bf_gladiator_bets(fight_id,user_id,fighter_identity,wager,profit_multiplier_milli)
   values(f.id,uid,identity,wager,profit_milli) returning * into b;$old$;
  new := $new$  insert into public.bf_gladiator_bets(fight_id,user_id,fighter_identity,wager,profit_multiplier_milli,profit_at_risk)
   values(f.id,uid,identity,wager,profit_milli,profit_amount) returning * into b;$new$;
  if position(old in src) = 0 then raise exception 'Could not find Gladiator bet insertion'; end if;
  src := replace(src, old, new);

  old := $old$   values(uid,wallet_event,'minigame',-wager,jsonb_build_object('fight_id',f.id,'bet_id',b.id,
    'wager',wager,'fighter_identity',identity,'reward','gladiator_pit'));$old$;
  new := $new$   values(uid,wallet_event,'minigame',-loss_amount,jsonb_build_object('fight_id',f.id,'bet_id',b.id,
    'wager',wager,'profit_at_risk',profit_amount,'loss_total',loss_amount,
    'fighter_identity',identity,'reward','gladiator_pit'));$new$;
  if position(old in src) = 0 then raise exception 'Could not find Gladiator wager debit'; end if;
  src := replace(src, old, new);

  old := '  update public.bf_wallets set balance=balance-wager,updated_at=clock_timestamp() where user_id=uid;';
  new := '  update public.bf_wallets set balance=balance-loss_amount,updated_at=clock_timestamp() where user_id=uid;';
  if position(old in src) = 0 then raise exception 'Could not find Gladiator wallet debit'; end if;
  src := replace(src, old, new);

  old := $old$result_value:=jsonb_build_object('fight_id',f.id,'bet_id',b.id,'wager',wager,'status','open');$old$;
  new := $new$result_value:=jsonb_build_object('fight_id',f.id,'bet_id',b.id,'wager',wager,
   'profit_at_risk',profit_amount,'loss_total',loss_amount,'status','open');$new$;
  if position(old in src) = 0 then raise exception 'Could not find Gladiator bet response'; end if;
  src := replace(src, old, new);

  old := $old$  perform public.bf_credit_coins(uid,'gladiator-refund:'||b.id,'minigame',b.wager,
    jsonb_build_object('fight_id',f.id,'bet_id',b.id,'reward','gladiator_bet_refund'));$old$;
  new := $new$  perform public.bf_credit_coins(uid,'gladiator-refund:'||b.id,'minigame',b.wager+b.profit_at_risk,
    jsonb_build_object('fight_id',f.id,'bet_id',b.id,'wager',b.wager,
     'profit_at_risk',b.profit_at_risk,'reward','gladiator_bet_refund'));$new$;
  if position(old in src) = 0 then raise exception 'Could not find Gladiator cancellation refund'; end if;
  src := replace(src, old, new);

  old := $old$result_value:=jsonb_build_object('fight_id',f.id,'bet_id',b.id,'wager',b.wager,'status','cancelled');$old$;
  new := $new$result_value:=jsonb_build_object('fight_id',f.id,'bet_id',b.id,'wager',b.wager,
   'profit_at_risk',b.profit_at_risk,'refund_total',b.wager+b.profit_at_risk,'status','cancelled');$new$;
  if position(old in src) = 0 then raise exception 'Could not find Gladiator cancellation response'; end if;
  src := replace(src, old, new);
  execute src;

  src := pg_get_functiondef('public.bf_gladiator_advance()'::regprocedure);
  old := 'bet_row.wager+profit_amount,jsonb_build_object(''fight_id'',old.id,''bet_id'',bet_row.id,';
  new := 'bet_row.wager+profit_amount+bet_row.profit_at_risk,jsonb_build_object(''fight_id'',old.id,''bet_id'',bet_row.id,';
  if position(old in src) = 0 then raise exception 'Could not find Gladiator winning payout'; end if;
  src := replace(src, old, new);

  old := '''wager'',bet_row.wager,''profit'',profit_amount,''winner'',winner,';
  new := '''wager'',bet_row.wager,''profit'',profit_amount,''profit_at_risk'',bet_row.profit_at_risk,''winner'',winner,';
  if position(old in src) = 0 then raise exception 'Could not find Gladiator winning payout details'; end if;
  src := replace(src, old, new);
  execute src;

  src := pg_get_functiondef('public.bf_gladiator_state()'::regprocedure);
  old := '''profit'',b.profit,';
  new := '''profit'',b.profit,''profit_at_risk'',b.profit_at_risk,';
  if position(old in src) = 0 then raise exception 'Could not find Gladiator bet state fields'; end if;
  src := replace(src, old, new);
  execute src;
end
$patch$;

notify pgrst, 'reload schema';
commit;
