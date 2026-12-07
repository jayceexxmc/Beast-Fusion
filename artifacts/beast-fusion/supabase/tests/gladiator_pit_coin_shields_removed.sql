do $test$
declare
  definition text:=pg_get_functiondef('public.bf_gladiator_action(text,jsonb)'::regprocedure);
begin
  assert position('use_coin_shield' in definition)=0,
    'New Gladiator Pit requests must not accept Coin Shield selection';
  assert position('bf_coin_shield_consume_many' in definition)=0,
    'New Gladiator Pit bets must not spend Coin Shields';
  assert position('bf_coin_shield_refund_many' in definition)>0,
    'Previously shielded open bets must still refund shields if cancelled';
  assert position('wager not between 1 and 5000' in definition)>0,
    'Gladiator Pit wager cap must remain 5,000 coins';
end
$test$;
