\set ON_ERROR_STOP on
begin;
do $$ begin if current_database()<>'beast_fusion_test' then raise exception 'Disposable test DB required';end if;end $$;

-- Deterministic boundaries and maximum amounts, only inside this rolled-back test.
create or replace function public.bf_random_int(p_limit integer) returns integer
language sql volatile as $$ select case when p_limit=100 then current_setting('beast.test_roll')::integer else p_limit-1 end $$;

do $test$
declare u uuid:='00000000-0000-0000-0000-000000000071';c uuid;o jsonb;prev jsonb;
 r jsonb;again jsonb;task uuid;req uuid;minutes integer;roll integer;expected text;
 food_before integer;coins_before bigint;copies_before bigint;waiting boolean;rejected boolean;
begin
 insert into auth.users(id,email,raw_user_meta_data) values(u,'duration@game.test','{"username":"DurationTester"}');
 perform set_config('request.jwt.claim.sub',u::text,true);
 select id into c from public.cards where owner_id=u limit 1;
 perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));
 for minutes in 1..10 loop
  o:=public.bf_exploration_rewards(minutes);
  assert (o#>>'{coins,chance}')::integer+(o#>>'{food,chance}')::integer+
   (o#>>'{xp_gain,chance}')::integer+(o#>>'{xp_loss,chance}')::integer+(o#>>'{card,chance}')::integer=100;
  if prev is not null then
   assert(o#>>'{coins,min}')::integer>(prev#>>'{coins,min}')::integer;
   assert(o#>>'{coins,max}')::integer>(prev#>>'{coins,max}')::integer;
   assert(o#>>'{xp_gain,min}')::integer>(prev#>>'{xp_gain,min}')::integer;
   assert(o#>>'{food,max}')::integer>=(prev#>>'{food,max}')::integer;
   assert(o#>>'{card,chance}')::integer>(prev#>>'{card,chance}')::integer;
   assert(o#>>'{cosmetic,chance}')::integer>(prev#>>'{cosmetic,chance}')::integer;
   assert(o#>>'{xp_loss,chance}')::integer<(prev#>>'{xp_loss,chance}')::integer;
  end if;
  prev:=o;
  foreach roll in array array[27,28,51,52,73,74,86-minutes,87-minutes,99,
   (o#>>'{cosmetic,chance}')::integer-1,(o#>>'{cosmetic,chance}')::integer] loop
   perform set_config('beast.test_roll',roll::text,true);
   task:=gen_random_uuid();req:=gen_random_uuid();waiting:=roll=99;
   update public.bf_companions set level=5,xp=50,last_tick=clock_timestamp() where card_id=c;
   update public.bf_care_active set exploration=jsonb_build_object('id',task,'minutes',minutes,
    'required_taps',20*minutes,'taps',case when waiting then 0 else 20*minutes end,
    'ends_at',clock_timestamp()+case when waiting then interval '-1 minute' else interval '10 minutes' end) where user_id=u;
   assert(public.bf_care_state()->'exploration_rewards')=o;
   select food into food_before from public.bf_care_wallets where user_id=u;
   select balance into coins_before from public.bf_wallets where user_id=u;
   select sum(copies) into copies_before from public.cards where owner_id=u;
   -- Browser-supplied duration cannot change the stored trip's reward.
   r:=public.bf_care_action('finish_explore',jsonb_build_object('task_id',task,'request_id',req,'minutes',100));
   expected:=case when roll<28 then 'coins' when roll<52 then 'food' when roll<74 then 'xp'
    when roll<87-minutes then 'xp' else 'card' end;
   assert r->'event'->>'kind'=expected;
   if expected='coins' then
    assert(r->'event'->>'coins')::integer=(o#>>'{coins,max}')::integer;
   elsif expected='food' then
    assert(r->'event'->>'food')::integer=(o#>>'{food,max}')::integer;
   elsif expected='xp' then
    assert(r->'event'->>'xp_change')::integer=case when roll<74 then (o#>>'{xp_gain,max}')::integer else -25 end;
   else
    assert(select sum(copies)=copies_before+1 from public.cards where owner_id=u);
   end if;
   assert(r->'event'->'cosmetic'<>'null'::jsonb)=(roll<(o#>>'{cosmetic,chance}')::integer);
   again:=public.bf_care_action('finish_explore',jsonb_build_object('task_id',task,'request_id',req));
   assert again->'event'=r->'event';
   assert(select balance=coins_before+coalesce((r->'event'->>'coins')::integer,0) from public.bf_wallets where user_id=u);
   assert(select food=food_before+coalesce((r->'event'->>'food')::integer,0) from public.bf_care_wallets where user_id=u);
  end loop;
 end loop;
 o:=public.bf_exploration_rewards(10);
 assert(o#>>'{coins,min}')::integer=28 and(o#>>'{coins,max}')::integer=76;
 assert(o#>>'{food,min}')::integer=4 and(o#>>'{food,max}')::integer=10;
 assert(o#>>'{xp_gain,min}')::integer=38 and(o#>>'{xp_gain,max}')::integer=86;
 assert(o#>>'{card,chance}')::integer=23 and(o#>>'{cosmetic,chance}')::integer=52;
 assert(o#>>'{xp_loss,chance}')::integer=3;
 rejected:=false;begin perform public.bf_exploration_rewards(11);exception when others then rejected:=true;end;assert rejected;
 assert not has_function_privilege('authenticated','public.bf_explore_cosmetic(uuid,uuid)','EXECUTE');
 assert jsonb_array_length(public.bf_care_state()->'exploration_reward_tiers')=3;
 raise notice 'PASS: duration odds sum100 and improve monotonically; every reward boundary for1–10minutes; tap/wait completion; cosmetic independence; payload spoofing and duplicate reward prevention.';
end $test$;
rollback;
