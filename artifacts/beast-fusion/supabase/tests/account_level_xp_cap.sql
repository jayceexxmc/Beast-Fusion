-- Run after migration 282 on a disposable or development database.
begin;
do $$
declare
 u uuid:=gen_random_uuid();
 state jsonb;
begin
 assert public.bf_account_xp_required_for_level(1)=100;
 assert public.bf_account_xp_required_for_level(2)=150;
 assert public.bf_account_xp_required_for_level(99)=5000;
 assert public.bf_account_xp_required_for_level(100)=5000;
 assert public.bf_account_xp_required_for_level(10000)=5000;
 assert public.bf_account_xp_before_level(99)=247450;
 assert public.bf_account_xp_before_level(100)=252450;
 assert public.bf_account_xp_before_level(101)=257450;
 assert public.level_for_xp(0)=1;
 assert public.level_for_xp(99)=1;
 assert public.level_for_xp(100)=2;
 assert public.level_for_xp(249)=2;
 assert public.level_for_xp(250)=3;
 assert public.level_for_xp(252449)=99;
 assert public.level_for_xp(252450)=100;
 assert public.level_for_xp(257449)=100;
 assert public.level_for_xp(257450)=101;
 assert public.level_for_xp(1002450)=250;

 insert into auth.users(id,email,raw_user_meta_data)
 values(u,'account-xp-cap-'||u||'@game.test',jsonb_build_object('username','AccountXPCapTester'));
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.initialize_profile();
 insert into public.bf_account_level_reward_baselines(user_id,no_backpay_through_level)
 values(u,20);
 set local bf.account_level_rebase='true';
 update public.profiles set total_xp=23200,level=30 where id=u;
 state:=public.bf_level_reward_state(1);
 assert state->>'level'='30';
 assert state->'milestones'->0->>'status'='locked';
 assert state->'milestones'->1->>'status'='locked';
 assert state->'milestones'->2->>'status'='pending';
 assert state->'milestones'->3->>'status'='locked';
 assert state->>'xp_required'='1550';
 assert state->>'xp_to_next'='1550';

 perform public.bf_level_record(u,35);
 assert (select array_agg(level order by level) from public.bf_level_rewards where user_id=u)=array[30];
 perform public.bf_level_avatar_record(u,25);
 assert (select array_agg(level order by level) from public.bf_level_avatar_rewards where user_id=u)=array[25];
end $$;
rollback;
