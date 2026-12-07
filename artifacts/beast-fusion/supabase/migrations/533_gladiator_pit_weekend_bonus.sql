begin;

do $patch$
declare
  definition text;
  changed text;
  old_claim text := $old_claim$perform public.bf_credit_coins(uid,'gladiator-win:'||b.id,'minigame',
     b.wager+b.profit+b.profit_at_risk,
     jsonb_build_object('fight_id',b.fight_id,'bet_id',b.id,'wager',b.wager,
       'profit',b.profit,'profit_at_risk',b.profit_at_risk,'reward','gladiator_pit'));
   update public.profiles set total_xp=total_xp+250 where id=uid;
   update public.bf_gladiator_bets set reward_claimed_at=clock_timestamp() where id=b.id;
   result_value:=jsonb_build_object('bet_id',b.id,'coins',b.wager+b.profit+b.profit_at_risk,
     'account_xp',250,'status','claimed');$old_claim$;
  new_claim text := $new_claim$now_at:=clock_timestamp();
   profit_amount:=b.profit*case when public.bf_is_double_reward_weekend(now_at) then 2 else 1 end;
   perform public.bf_credit_coins(uid,'gladiator-return:'||b.id,'minigame',
     b.wager+b.profit_at_risk,
     jsonb_build_object('fight_id',b.fight_id,'bet_id',b.id,'wager',b.wager,
       'profit_at_risk',b.profit_at_risk,'reward','gladiator_pit_return','fixed_coin_reward',true));
   if profit_amount>0 then
    perform public.bf_credit_coins(uid,'gladiator-profit:'||b.id,'minigame',profit_amount,
     jsonb_build_object('fight_id',b.fight_id,'bet_id',b.id,'wager',b.wager,
       'profit',profit_amount,'base_coin_reward',b.profit,
       'weekend_reward_multiplier',case when public.bf_is_double_reward_weekend(now_at) then 2 else 1 end,
       'reward','gladiator_pit_profit','fixed_coin_reward',true));
   end if;
   perform set_config('bf.weekend_skip_xp','true',true);
   update public.profiles
     set total_xp=total_xp+250*case when public.bf_is_double_reward_weekend(now_at) then 2 else 1 end
     where id=uid;
   perform set_config('bf.weekend_skip_xp','false',true);
   update public.bf_gladiator_bets set reward_claimed_at=clock_timestamp(),profit=profit_amount,
     account_xp=250*case when public.bf_is_double_reward_weekend(now_at) then 2 else 1 end where id=b.id;
   result_value:=jsonb_build_object('bet_id',b.id,'coins',b.wager+b.profit_at_risk+profit_amount,
     'base_coins',b.wager+b.profit+b.profit_at_risk,
     'account_xp',250*case when public.bf_is_double_reward_weekend(now_at) then 2 else 1 end,
     'weekend_reward_multiplier',case when public.bf_is_double_reward_weekend(now_at) then 2 else 1 end,
     'status','claimed');$new_claim$;
  old_cancel text := $old_cancel$perform public.bf_credit_coins(uid,'gladiator-refund:'||b.id,'minigame',b.wager+b.profit_at_risk,
    jsonb_build_object('fight_id',f.id,'bet_id',b.id,'wager',b.wager,
     'profit_at_risk',b.profit_at_risk,'reward','gladiator_bet_refund'));$old_cancel$;
  new_cancel text := $new_cancel$perform public.bf_credit_coins(uid,'gladiator-refund:'||b.id,'minigame',b.wager+b.profit_at_risk,
    jsonb_build_object('fight_id',f.id,'bet_id',b.id,'wager',b.wager,
     'profit_at_risk',b.profit_at_risk,'reward','gladiator_bet_refund','fixed_coin_reward',true));$new_cancel$;
begin
  definition:=pg_get_functiondef('public.bf_gladiator_action(text,jsonb)'::regprocedure);
  if position(old_claim in definition)>0 and position(old_cancel in definition)>0 then
    changed:=replace(replace(definition,old_claim,new_claim),old_cancel,new_cancel);
    execute changed;
  elsif position(new_claim in definition)>0 and position(new_cancel in definition)>0 then
    null;
  else
    raise exception 'Unexpected Gladiator Pit claim/refund reward logic';
  end if;
end
$patch$;

do $patch$
declare
  definition text;
  changed text;
  old_loss text := 'update public.bf_gladiator_bets set status=''lost'',account_xp=100,settled_at=now_at,loss_accepted_at=now_at where id=bet_row.id;';
  new_loss text := 'update public.bf_gladiator_bets set status=''lost'',account_xp=case when public.bf_is_double_reward_weekend(now_at) then 200 else 100 end,settled_at=now_at,loss_accepted_at=now_at where id=bet_row.id;';
  old_shield_refund text := $old_refund$perform public.bf_credit_coins(bet_row.user_id,'gladiator-shield-loss:'||bet_row.id::text,'minigame',
      bet_row.wager+bet_row.profit_at_risk,jsonb_build_object('fight_id',old.id,'bet_id',bet_row.id,
       'coin_shields_used',bet_row.coin_shields_used,'coins_protected',bet_row.wager+bet_row.profit_at_risk));$old_refund$;
  new_shield_refund text := $new_refund$perform public.bf_credit_coins(bet_row.user_id,'gladiator-shield-loss:'||bet_row.id::text,'minigame',
      bet_row.wager+bet_row.profit_at_risk,jsonb_build_object('fight_id',old.id,'bet_id',bet_row.id,
       'coin_shields_used',bet_row.coin_shields_used,'coins_protected',bet_row.wager+bet_row.profit_at_risk,'fixed_coin_reward',true));$new_refund$;
  old_win_message text := $old_message$case when bet_row.fighter_identity=winner
        then 'Your fighter won. Visit the Gladiator Pit to collect '
          ||(bet_row.wager+profit_amount+bet_row.profit_at_risk)::text
          ||' coins and 250 account XP.'||case when bet_row.coin_shields_used>0 then ' Coin Shields spent: '||bet_row.coin_shields_used::text||'.' else '' end$old_message$;
  new_win_message text := $new_message$case when bet_row.fighter_identity=winner
        then 'Your fighter won. Visit the Gladiator Pit to collect the wager and risk reserve plus net profit and account XP. An active Double Weekend bonus applies to eligible Pit profit and XP when collected.'||case when bet_row.coin_shields_used>0 then ' Coin Shields spent: '||bet_row.coin_shields_used::text||'.' else '' end$new_message$;
  old_xp_phrase text := 'You received 100 account XP.';
  new_xp_phrase text := 'Account XP was awarded.';
  old_count integer;
  new_count integer;
begin
  definition:=pg_get_functiondef('public.bf_gladiator_advance()'::regprocedure);
  if position(old_loss in definition)>0
    and position(old_shield_refund in definition)>0
    and position(old_win_message in definition)>0 then
    old_count:=(length(definition)-length(replace(definition,old_xp_phrase,'')))/length(old_xp_phrase);
    if old_count<>2 then raise exception 'Unexpected Gladiator Pit loss XP notices'; end if;
    changed:=replace(replace(replace(definition,old_loss,new_loss),old_shield_refund,new_shield_refund),old_win_message,new_win_message);
    changed:=replace(changed,old_xp_phrase,new_xp_phrase);
    execute changed;
  else
    new_count:=(length(definition)-length(replace(definition,new_xp_phrase,'')))/length(new_xp_phrase);
    if position(new_loss in definition)=0 or position(new_shield_refund in definition)=0
      or position(new_win_message in definition)=0 or new_count<>2 then
      raise exception 'Unexpected Gladiator Pit settlement reward logic';
    end if;
  end if;
end
$patch$;

notify pgrst, 'reload schema';
commit;
