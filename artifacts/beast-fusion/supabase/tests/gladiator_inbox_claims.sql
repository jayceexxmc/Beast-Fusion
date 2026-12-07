begin;

do $test$
declare
  uid uuid := gen_random_uuid();
  other_uid uuid := gen_random_uuid();
  blocked_uid uuid := gen_random_uuid();
  limit_uid uuid := gen_random_uuid();
  request_id uuid := gen_random_uuid();
  other_request_id uuid := gen_random_uuid();
  loss_ack_request_id uuid := gen_random_uuid();
  blocked_request_id uuid := gen_random_uuid();
  limit_request_id uuid := gen_random_uuid();
  test_bet_id uuid;
  fight_row public.bf_gladiator_fights;
  bet_row public.bf_gladiator_bets;
  losing_bet public.bf_gladiator_bets;
  inbox_id uuid;
  wallet_after bigint;
  xp_before bigint;
  xp_after bigint;
  loser_xp_before bigint;
  winner_xp_before bigint;
  weekend_multiplier integer;
  expected_profit integer;
  claim_rejected boolean := false;
  result_value jsonb;
  blocked_rejected boolean := false;
  limit_rejected boolean := false;
  rejected_message text;
begin
  insert into auth.users(id,email,raw_user_meta_data)
    values(uid,uid::text||'@gladiator.test','{"username":"PitResultQA"}');
  insert into public.bf_wallets(user_id,balance) values(uid,5000);
  perform set_config('request.jwt.claim.sub',uid::text,true);

  perform public.bf_gladiator_state();
  select * into fight_row from public.bf_gladiator_fights
    where hour_start<=clock_timestamp() and hour_start+interval '1 hour'>clock_timestamp()
    order by hour_start desc limit 1 for update;
  assert fight_row.id is not null, 'The Pit must provide an open hourly fight';
  update public.bf_gladiator_fights
    set profit_a_milli=6000,profit_b_milli=6000 where id=fight_row.id;
  select total_xp into xp_before from public.profiles where id=uid;

  perform public.bf_gladiator_action('bet',jsonb_build_object(
    'request_id',gen_random_uuid(),'fighter_identity',fight_row.fighter_a->>'identity','wager',1000));
  select balance into wallet_after from public.bf_wallets where user_id=uid;
  assert wallet_after=-2000, 'A maximum-profit loss reserve is charged in full when the wager is placed';

  insert into auth.users(id,email,raw_user_meta_data)
    values(other_uid,other_uid::text||'@gladiator.test','{"username":"PitResultQA2"}');
  insert into public.bf_wallets(user_id,balance) values(other_uid,5000);
  insert into auth.users(id,email,raw_user_meta_data)
    values(limit_uid,limit_uid::text||'@gladiator.test','{"username":"PitLimitQA"}');
  insert into public.bf_wallets(user_id,balance) values(limit_uid,10000);
  select total_xp into loser_xp_before from public.profiles where id=other_uid;
  perform set_config('request.jwt.claim.sub',other_uid::text,true);
  perform public.bf_gladiator_action('bet',jsonb_build_object(
    'request_id',other_request_id,'fighter_identity',fight_row.fighter_b->>'identity','wager',1000));
  assert (select balance from public.bf_wallets where user_id=other_uid)=-2000,
    'The other fighter can also reserve the full maximum-profit loss';

  perform set_config('request.jwt.claim.sub',limit_uid::text,true);
  begin
    perform public.bf_gladiator_action('bet',jsonb_build_object(
      'request_id',limit_request_id,'fighter_identity',fight_row.fighter_a->>'identity','wager',5001));
  exception when others then
    limit_rejected:=true;
    rejected_message:=sqlerrm;
  end;
  assert limit_rejected and rejected_message like '%5,000%',
    'A bet over the 5,000-coin limit must be rejected';
  assert (select balance from public.bf_wallets where user_id=limit_uid)=10000
    and not exists(select 1 from public.bf_gladiator_bets where user_id=limit_uid and fight_id=fight_row.id),
    'An over-limit bet must not debit coins or create a wager';

  insert into auth.users(id,email,raw_user_meta_data)
    values(blocked_uid,blocked_uid::text||'@gladiator.test','{"username":"PitFloorQA"}');
  insert into public.bf_wallets(user_id,balance) values(blocked_uid,-1);
  perform set_config('request.jwt.claim.sub',blocked_uid::text,true);
  begin
    perform public.bf_gladiator_action('bet',jsonb_build_object(
      'request_id',blocked_request_id,'fighter_identity',fight_row.fighter_a->>'identity','wager',1000));
  exception when others then
    blocked_rejected:=true;
    rejected_message:=sqlerrm;
  end;
  assert blocked_rejected and rejected_message like '%negative coin balance%',
    'A player who starts below zero must not place another Pit bet';
  assert (select balance from public.bf_wallets where user_id=blocked_uid)=-1
    and not exists(select 1 from public.bf_gladiator_bets where user_id=blocked_uid and fight_id=fight_row.id),
    'A rejected over-limit bet must not debit coins or create a wager';

  update public.bf_gladiator_fights set hour_start=clock_timestamp()-interval '3 days'
    where id=fight_row.id;
  perform public.bf_gladiator_advance();
  select * into bet_row from public.bf_gladiator_bets where fight_id=fight_row.id and status='won';
  select * into losing_bet from public.bf_gladiator_bets where fight_id=fight_row.id and status='lost';
  assert bet_row.id is not null and losing_bet.id is not null, 'The two opposing wagers must settle as one win and one loss';
  weekend_multiplier:=case when public.bf_is_double_reward_weekend(clock_timestamp()) then 2 else 1 end;
  expected_profit:=6000*weekend_multiplier;
  winner_xp_before:=case when bet_row.user_id=uid then xp_before else loser_xp_before end;
  assert bet_row.reward_claimed_at is not null and losing_bet.loss_accepted_at is not null,
    'Wins and losses are both automatically settled when the fight ends';
  assert bet_row.account_xp=250*weekend_multiplier and losing_bet.account_xp=100*weekend_multiplier,
    'Automatic settlement awards the normal XP and applies any active weekend multiplier';
  assert bet_row.profit=expected_profit,
    'Automatic settlement pays the stored odds and applies any active weekend profit multiplier';
  select balance into wallet_after from public.bf_wallets where user_id=bet_row.user_id;
  assert wallet_after=5000+expected_profit,
    'The winning account receives the wager reserve, risk reserve, and net profit automatically';
  select total_xp into xp_after from public.profiles where id=bet_row.user_id;
  assert xp_after=winner_xp_before+250*weekend_multiplier,
    'The winning bettor receives account XP automatically at settlement';
  assert (select total_xp from public.profiles where id=losing_bet.user_id)=loser_xp_before+100*weekend_multiplier,
    'The losing bettor receives the normal account XP immediately at settlement';

  for test_bet_id in select candidate.id from public.bf_gladiator_bets candidate where candidate.fight_id=fight_row.id loop
    select id into inbox_id from public.bf_inbox_messages
      where request_payload->>'bet_id'=test_bet_id::text and request_payload->>'kind'='gladiator_pit_result';
    assert inbox_id is not null, 'Each settlement must send an Inbox result message';
    assert exists(select 1 from public.bf_inbox_recipients where user_id=(select user_id from public.bf_gladiator_bets where id=test_bet_id) and message_id=inbox_id),
      'Each result message must be delivered to its player';
    assert (select action_path from public.bf_inbox_messages where id=inbox_id)
      = '/minigames/gladiator-pit?bet='||test_bet_id::text, 'Each Inbox result must link back to its wager';
    if test_bet_id=losing_bet.id then
      assert (select title from public.bf_inbox_messages where id=inbox_id) like '%automatically settled%',
        'The loss Inbox message must explain that it was settled automatically';
      assert (select body from public.bf_inbox_messages where id=inbox_id) like '%no acceptance is needed%',
        'The loss Inbox message must not ask the player to accept it';
      assert (select body from public.bf_inbox_messages where id=inbox_id) like '%Account XP was awarded%',
        'The loss Inbox message must show the XP reward';
      assert (select balance from public.bf_wallets where user_id=losing_bet.user_id)=-2000,
        'The losing result keeps its reserved loss without another debit';
    elsif test_bet_id=bet_row.id then
      assert (select title from public.bf_inbox_messages where id=inbox_id) like '%automatically settled%',
        'The win Inbox message must explain that the reward was automatically settled';
      assert (select body from public.bf_inbox_messages where id=inbox_id) like '%automatically settled%',
        'The win Inbox message must be informational, not a claim prompt';
      assert (select balance from public.bf_wallets where user_id=bet_row.user_id)=5000+expected_profit,
        'The winning reserve and profit are credited exactly once';
    end if;
  end loop;

  perform set_config('request.jwt.claim.sub',bet_row.user_id::text,true);
  begin
    perform public.bf_gladiator_action('claim',jsonb_build_object('request_id',request_id,'bet_id',bet_row.id));
  exception when others then claim_rejected:=true;
  end;
  assert claim_rejected, 'A settled victory must not expose a second collectible reward';
  select balance into wallet_after from public.bf_wallets where user_id=bet_row.user_id;
  select total_xp into xp_after from public.profiles where id=bet_row.user_id;
  assert wallet_after=5000+expected_profit and xp_after=winner_xp_before+250*weekend_multiplier,
    'A legacy claim attempt does not duplicate automatically settled rewards';
  assert (select count(*) from public.bf_coin_events where user_id=bet_row.user_id and event_key='gladiator-return:'||bet_row.id)=1
    and (select count(*) from public.bf_coin_events where user_id=bet_row.user_id and event_key='gladiator-profit:'||bet_row.id)=1,
    'The return and profit coin events are each recorded exactly once';

  perform set_config('request.jwt.claim.sub',losing_bet.user_id::text,true);
  result_value:=public.bf_gladiator_action('accept_loss',jsonb_build_object('request_id',loss_ack_request_id,'bet_id',losing_bet.id));
  assert result_value->>'status'='accepted',
    'The legacy acknowledgement action remains safely compatible with automatic settlement';
  perform public.bf_gladiator_action('accept_loss',jsonb_build_object('request_id',gen_random_uuid(),'bet_id',losing_bet.id));
  assert (select balance from public.bf_wallets where user_id=losing_bet.user_id)=-2000,
    'A repeated legacy acknowledgement must not charge or refund the wager again';
  assert (select total_xp from public.profiles where id=losing_bet.user_id)=loser_xp_before+100*weekend_multiplier,
    'Repeated loss acknowledgements must not duplicate the XP settlement reward';
  raise notice 'PASS Gladiator Pit: negative-balance bet block, wager cap, Inbox results, exactly-once automatic win payouts and automatic loss settlement';
end
$test$;

rollback;
