begin;
do $test$
declare
 normal_user uuid:='b1b1e804-0000-0000-0000-000000000001';
 bonus_user uuid:='b1b1e804-0000-0000-0000-000000000002';
 normal_request uuid:=gen_random_uuid();
 bonus_request uuid:=gen_random_uuid();
 normal_receipt jsonb;
 bonus_receipt jsonb;
 baseline_xp integer;
begin
 insert into auth.users(id,email,raw_user_meta_data)
 values
  (normal_user,'bible-reward-normal@game.test','{"username":"BibleRewardNormal"}'),
  (bonus_user,'bible-reward-bonus@game.test','{"username":"BibleRewardBonus"}');
 insert into public.bf_bible_progress(user_id,seconds)
 values(normal_user,600),(bonus_user,600);

 select total_xp into baseline_xp from public.profiles where id=normal_user;
 perform set_config('test.double_reward','false',true);
 normal_receipt:=public.bf_bible_claim(normal_user,normal_request);
 assert(normal_receipt->>'coins'='1000' and normal_receipt->>'account_xp'='1000');
 assert(normal_receipt->>'reward_bonus_multiplier'='1');
 assert(public.bf_bible_claim(normal_user,normal_request)=normal_receipt);
 assert(select total_xp=baseline_xp+1000 from public.profiles where id=normal_user);
 assert(select count(*)=1 and sum(amount)=1000 and bool_and(details->>'fixed_coin_reward'='true')
  from public.bf_coin_events where user_id=normal_user and kind='bible');

 select total_xp into baseline_xp from public.profiles where id=bonus_user;
 perform set_config('test.double_reward','true',true);
 bonus_receipt:=public.bf_bible_claim(bonus_user,bonus_request);
 assert(bonus_receipt->>'coins'='2000' and bonus_receipt->>'account_xp'='2000');
 assert(bonus_receipt->>'reward_bonus_multiplier'='2');
 assert(public.bf_bible_claim(bonus_user,bonus_request)=bonus_receipt);
 assert(select total_xp=baseline_xp+2000 from public.profiles where id=bonus_user);
 assert(select successful_claims=1 and seconds=0 from public.bf_bible_progress where user_id=bonus_user);
 assert(select count(*)=1 and sum(amount)=2000
   and bool_and(details->>'fixed_coin_reward'='true')
   and bool_and(details->>'reward_bonus_multiplier'='2')
  from public.bf_coin_events where user_id=bonus_user and kind='bible');

 begin
  perform public.bf_bible_claim(bonus_user,gen_random_uuid());
  raise exception 'A second claim without ten eligible minutes should be rejected';
 exception when raise_exception then
  assert sqlerrm like 'Complete 10 eligible%';
 end;
 assert(select total_xp=baseline_xp+2000 from public.profiles where id=bonus_user);
 assert(select count(*)=1 and sum(amount)=2000
  from public.bf_coin_events where user_id=bonus_user and kind='bible');

 raise notice 'PASS normal claims pay 1,000/1,000; active Double Weekend claims pay 2,000/2,000; retries and ineligible claims remain safe.';
end $test$;
rollback;
