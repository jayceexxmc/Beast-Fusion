begin;

do $test$
declare
  payout_definition text:=pg_get_functiondef('public.bf_level_coin_reward()'::regprocedure);
  preview_definition text:=pg_get_functiondef('public.bf_level_reward_state(integer)'::regprocedure);
begin
  if public.bf_account_level_coin_amount(0)<>0
    or public.bf_account_level_coin_amount(1)<>0
    or public.bf_account_level_coin_amount(2)<>100
    or public.bf_account_level_coin_amount(10)<>900
    or public.bf_account_level_coin_amount(11)<>1000
    or public.bf_account_level_coin_amount(12)<>1000
    or public.bf_account_level_coin_amount(100)<>1000
    or public.bf_account_level_coin_amount(2147483647)<>1000 then
    raise exception 'Account level coin rewards do not follow the 1,000-coin cap';
  end if;

  if position('bf_account_level_coin_amount(lvl)' in payout_definition)=0 then
    raise exception 'Account level-up payouts no longer use the capped coin helper';
  end if;
  if position('bf_account_level_coin_amount(lvl+1)' in preview_definition)=0 then
    raise exception 'Account level reward preview no longer uses the capped coin helper';
  end if;
end
$test$;

rollback;
