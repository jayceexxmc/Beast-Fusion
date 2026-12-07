begin;
do $test$
declare
 u uuid:='b1b1e803-0000-0000-0000-000000000001';
 req uuid:=gen_random_uuid();
 r jsonb;
 baseline integer;
begin
 insert into auth.users(id,email,raw_user_meta_data)
 values(u,'bible-reward-1000@game.test','{"username":"BibleReward1000"}');
 insert into public.bf_bible_progress(user_id,seconds) values(u,600);
 select total_xp into baseline from public.profiles where id=u;

 r:=public.bf_bible_claim(u,req);
 assert(r->>'coins')::integer=1000 and(r->>'account_xp')::integer=1000;
 assert public.bf_bible_claim(u,req)=r;
 assert(select total_xp=baseline+1000 from public.profiles where id=u);
 assert(select successful_claims=1 and seconds=0 from public.bf_bible_progress where user_id=u);
 assert(select count(*)=1 and sum(amount)=1000 and bool_and(details->>'fixed_coin_reward'='true')
  from public.bf_coin_events where user_id=u and kind='bible');

 begin
  perform public.bf_bible_claim(u,gen_random_uuid());
  raise exception 'A second claim without ten eligible minutes should be rejected';
 exception when raise_exception then
  assert sqlerrm like 'Complete 10 eligible%';
 end;
 assert(select total_xp=baseline+1000 from public.profiles where id=u);
 assert(select count(*)=1 and sum(amount)=1000 from public.bf_coin_events where user_id=u and kind='bible');

 raise notice 'PASS ten-minute Bible reward grants exactly 1,000 XP and coins; retries are idempotent and an ineligible second claim pays nothing.';
end $test$;
rollback;
