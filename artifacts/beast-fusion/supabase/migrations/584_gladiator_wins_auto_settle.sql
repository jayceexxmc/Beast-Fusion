begin;

do $migration$
declare
  definition text;
  old_declare text := 'profit_amount integer;settled_count integer:=0;';
  new_declare text := 'profit_amount integer;base_profit_amount integer;weekend_multiplier integer;settled_count integer:=0;';
  old_win_payout text := $old$
    profit_amount:=floor(bet_row.wager*bet_row.profit_multiplier_milli::numeric/1000)::integer;

    update public.bf_gladiator_bets set status='won',profit=profit_amount,account_xp=250,settled_at=now_at where id=bet_row.id;$old$;
  new_win_payout text := $new$
    base_profit_amount:=floor(bet_row.wager*bet_row.profit_multiplier_milli::numeric/1000)::integer;
    weekend_multiplier:=case when public.bf_is_double_reward_weekend(now_at) then 2 else 1 end;
    profit_amount:=base_profit_amount*weekend_multiplier;
    perform public.bf_credit_coins(bet_row.user_id,'gladiator-return:'||bet_row.id,'minigame',
      bet_row.wager+bet_row.profit_at_risk,
      jsonb_build_object('fight_id',old.id,'bet_id',bet_row.id,'wager',bet_row.wager,
        'profit_at_risk',bet_row.profit_at_risk,'reward','gladiator_pit_return','fixed_coin_reward',true));
    if profit_amount>0 then
      perform public.bf_credit_coins(bet_row.user_id,'gladiator-profit:'||bet_row.id,'minigame',profit_amount,
        jsonb_build_object('fight_id',old.id,'bet_id',bet_row.id,'wager',bet_row.wager,
          'profit',profit_amount,'base_coin_reward',base_profit_amount,
          'weekend_reward_multiplier',weekend_multiplier,'reward','gladiator_pit_profit','fixed_coin_reward',true));
    end if;
    perform set_config('bf.weekend_skip_xp','true',true);
    update public.profiles set total_xp=total_xp+250*weekend_multiplier where id=bet_row.user_id;
    perform set_config('bf.weekend_skip_xp','false',true);
    update public.bf_gladiator_bets set status='won',profit=profit_amount,account_xp=250*weekend_multiplier,
      reward_claimed_at=now_at,settled_at=now_at where id=bet_row.id;$new$;
  old_win_title text := '''Gladiator Pit win — reward ready''';
  new_win_title text := '''Gladiator Pit win — automatically settled''';
  old_win_message text := $old$
      case when bet_row.fighter_identity=winner
        then 'Your fighter won. Visit the Gladiator Pit to collect the wager and risk reserve plus net profit and account XP. An active Double Weekend bonus applies to eligible Pit profit and XP when collected.'||case when bet_row.coin_shields_used>0 then ' Coin Shields spent: '||bet_row.coin_shields_used::text||'.' else '' end$old$;
  new_win_message text := $new$
      case when bet_row.fighter_identity=winner
        then 'Your fighter won. The win was automatically settled when the fight ended: '
          ||(bet_row.wager+profit_amount+bet_row.profit_at_risk)::text||' coins total, including '
          ||profit_amount::text||' net profit, plus '||(250*weekend_multiplier)::text
          ||' account XP.'||case when bet_row.coin_shields_used>0 then ' Coin Shields spent: '||bet_row.coin_shields_used::text||'.' else '' end$new$;
begin
  definition:=pg_get_functiondef('public.bf_gladiator_advance()'::regprocedure);

  if position(old_declare in definition)>0 then
    definition:=replace(definition,old_declare,new_declare);
  elsif position(new_declare in definition)=0 then
    raise exception 'Unexpected Gladiator Pit settlement declarations';
  end if;

  if position(old_win_payout in definition)>0 then
    definition:=replace(definition,old_win_payout,new_win_payout);
  elsif position(new_win_payout in definition)=0 then
    raise exception 'Unexpected Gladiator Pit win payout branch';
  end if;

  if position(old_win_title in definition)>0 then
    definition:=replace(definition,old_win_title,new_win_title);
  elsif position(new_win_title in definition)=0 then
    raise exception 'Unexpected Gladiator Pit win Inbox title';
  end if;

  if position(old_win_message in definition)>0 then
    definition:=replace(definition,old_win_message,new_win_message);
  elsif position(new_win_message in definition)=0 then
    raise exception 'Unexpected Gladiator Pit win Inbox message';
  end if;

  execute definition;
end
$migration$;

-- Automatically settle any wins that were waiting for a player to collect
-- them before this change. Use the existing idempotent claim routine so
-- wallet event keys, weekend bonuses, and XP rules stay exactly consistent.
do $backfill$
declare
  pending record;
begin
  for pending in
    select id,user_id
    from public.bf_gladiator_bets
    where status='won' and reward_claimed_at is null
    order by settled_at,id
    for update
  loop
    perform set_config('request.jwt.claim.sub',pending.user_id::text,true);
    perform public.bf_gladiator_action(
      'claim',
      jsonb_build_object('request_id',gen_random_uuid(),'bet_id',pending.id)
    );

    update public.bf_inbox_messages message
    set title='Gladiator Pit win — automatically settled',
        body='Your previously pending Gladiator Pit win has now been automatically settled. The full wager and risk reserve were returned, and you received '
          ||(bet.wager+bet.profit+bet.profit_at_risk)::text||' coins total, including '
          ||bet.profit::text||' net profit, plus '||bet.account_xp::text||' account XP.'
          ||case when bet.coin_shields_used>0 then ' Coin Shields spent: '||bet.coin_shields_used::text||'.' else '' end
    from public.bf_gladiator_bets bet
    where bet.id=pending.id
      and message.request_payload->>'kind'='gladiator_pit_result'
      and message.request_payload->>'result'='won'
      and message.request_payload->>'bet_id'=bet.id::text;
  end loop;
  perform set_config('request.jwt.claim.sub','',true);
end
$backfill$;

notify pgrst, 'reload schema';
commit;
