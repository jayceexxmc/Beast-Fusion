begin;
set local client_min_messages=notice;
create table public.qa_level_coins_expected(
 user_id uuid primary key,level integer,old_coins bigint,due bigint,initial_balance bigint,
 message_id uuid,final_balance bigint,coin_events integer
);
do $setup$
declare r record;uid uuid;starting bigint;
begin
 for r in select * from(values
  (1,1,0::bigint,0::bigint),(2,2,100,0),(3,4,300,300),(4,4,100,500),
  (5,4,700,0),(6,7000,699900,2448950100),(7,3,300,0)
 ) cases(i,level,old_coins,due) loop
  uid:=('f2130000-0000-4000-8000-'||lpad(r.i::text,12,'0'))::uuid;
  insert into auth.users(id,email,raw_user_meta_data) values(uid,'level-'||r.i||'@qa.example.test',jsonb_build_object('username','level_coins_qa_'||r.i));
  perform set_config('request.jwt.claim.sub',uid::text,true);
  perform public.initialize_profile();perform public.bf_economy_state();
  perform set_config('session_replication_role','replica',true);
  update public.profiles set level=r.level,total_xp=100::bigint*(r.level-1)+25::bigint*(r.level-1)*(r.level-2) where id=uid;
  perform set_config('session_replication_role','origin',true);
  if r.old_coins>0 then
   perform public.bf_credit_coins(uid,'legacy-level-test','level',r.old_coins::integer,'{}');
  end if;
  select balance into starting from public.bf_wallets where user_id=uid;
  insert into public.qa_level_coins_expected(user_id,level,old_coins,due,initial_balance)
   values(uid,r.level,r.old_coins,r.due,starting);
 end loop;
end $setup$;
commit;

-- @APPLY_MIGRATION

begin;
set local client_min_messages=notice;
do $check$
declare r record;body text;message uuid;counted integer;state jsonb;inbox jsonb;uid uuid;before_balance bigint;actual bigint;
begin
 for r in select * from public.qa_level_coins_expected loop
  select balance into actual from public.bf_wallets where user_id=r.user_id;
  if actual<>r.initial_balance+r.due then raise exception 'Wrong backpay at level %: %',r.level,actual-r.initial_balance;end if;
  select count(*),min(m.id::text)::uuid into counted,message
   from public.bf_inbox_messages m join public.bf_inbox_recipients p on p.message_id=m.id
   where p.user_id=r.user_id and m.request_payload->>'type'='account_level_coin_backpay';
  if counted<>1 then raise exception 'Expected exactly one personal system message';end if;
  select m.body into body from public.bf_inbox_messages m
   where id=message and sender_id is null and sender_name='System' and audience='player' and target_id=r.user_id
   and gifts='[]'::jsonb and (request_payload->>'coins')::bigint=r.due;
  if body is null or position('level 3 earns 200' in body)=0 then raise exception 'Message missing explanation or safely empty gifts';end if;
  if r.due>0 and position(r.due::text||' coins directly to your balance' in body)=0 then raise exception 'Message missing exact credited amount';end if;
  if r.due=0 and position('No coins were removed' in body)=0 then raise exception 'Zero/backpay-overpayment explanation missing';end if;
 end loop;
 if (select count(*) from public.bf_coin_events where details->>'reason'='progressive_account_level_backpay' and user_id='f2130000-0000-4000-8000-000000000006')<>2 then
  raise exception 'Large backpay must use safe integer-sized credit chunks';
 end if;
 if exists(select 1 from public.bf_level_rewards where status='awarded') then raise exception 'Backpay changed milestone card rewards';end if;
 if has_table_privilege('authenticated','public.bf_level_coin_backpay_runs','SELECT')
  or has_function_privilege('authenticated','public.bf_account_level_coin_amount(integer)','EXECUTE') then raise exception 'Private migration helpers exposed';end if;
 raise notice 'PASS: exact backpay using real historic credits, missing credits, overpayments, large totals; one Inbox notice per current player; no claimable duplicate gift.';
 -- A real multi-level account update must credit every crossed level.
 uid:='f2130000-0000-4000-8000-000000000003';
 perform set_config('request.jwt.claim.sub',uid::text,true);
 select balance into before_balance from public.bf_wallets where user_id=uid;
 perform set_config('bf.reward_match_id','f2139999-0000-4000-8000-000000000001',true);
 update public.profiles set level=7,total_xp=1350 where id=uid;
 if (select balance from public.bf_wallets where user_id=uid)<>before_balance+1500 then raise exception 'Multi-level payout should be 400+500+600';end if;
 if (select array_agg(amount order by (details->>'level')::integer) from public.bf_coin_events where user_id=uid and event_key in('level:5','level:6','level:7'))<>array[400,500,600]::bigint[] then raise exception 'Wrong per-level receipts';end if;
 if (select count(*) from public.bf_coin_events where user_id=uid and event_key in('level:5','level:6','level:7') and details->>'match_id'='f2139999-0000-4000-8000-000000000001')<>3 then raise exception 'Lost existing match attribution';end if;
 update public.profiles set level=7 where id=uid;
 if (select balance from public.bf_wallets where user_id=uid)<>before_balance+1500 then raise exception 'Same-level update duplicated coins';end if;
 -- Real state RPC, authenticated role, including unchanged milestone metadata.
 perform set_config('request.jwt.claim.sub','f2130000-0000-4000-8000-000000000002',true);
 execute 'set local role authenticated';
 state:=public.bf_level_reward_state(null);
 inbox:=public.bf_inbox_list();
 execute 'reset role';
 if (state->>'per_level_coins')::integer<>200 or (state->>'level_coin_step')::integer<>100 or state->'milestones' is null then raise exception 'Progress tracker metadata incorrect';end if;
 if position(md5('system:progressive-account-level-coins:f2130000-0000-4000-8000-000000000002') in replace(inbox::text,'-',''))=0
  or position(md5('system:progressive-account-level-coins:f2130000-0000-4000-8000-000000000003') in replace(inbox::text,'-',''))>0 then
  raise exception 'Authenticated Inbox must show only the player''s own backpay notice';
 end if;
 -- New players after the upgrade receive the new rule, not retroactive mail.
 uid:='f2130000-0000-4000-8000-000000000008';
 insert into auth.users(id,email,raw_user_meta_data) values(uid,'new-level@qa.example.test','{"username":"new_level_coins_qa"}');
 perform set_config('request.jwt.claim.sub',uid::text,true);
 perform public.initialize_profile();perform public.bf_economy_state();
 select balance into before_balance from public.bf_wallets where user_id=uid;
 update public.profiles set level=2,total_xp=100 where id=uid;
 if (select balance from public.bf_wallets where user_id=uid)<>before_balance+100 then raise exception 'First level-up must pay 100';end if;
 if exists(select 1 from public.bf_inbox_messages where target_id=uid and request_payload->>'type'='account_level_coin_backpay') then raise exception 'New player received old backpay notice';end if;
 update public.qa_level_coins_expected e set final_balance=w.balance,coin_events=(select count(*) from public.bf_coin_events c where c.user_id=e.user_id)
  from public.bf_wallets w where w.user_id=e.user_id;
 raise notice 'PASS: first and multi-level payouts, repeat updates, match metadata, authenticated reward tracker and post-upgrade new players.';
end $check$;
commit;

-- @APPLY_MIGRATION

set client_min_messages=notice;
do $repeat$
begin
 if exists(select 1 from public.qa_level_coins_expected e join public.bf_wallets w on w.user_id=e.user_id
  where e.final_balance<>w.balance or e.coin_events<>(select count(*) from public.bf_coin_events c where c.user_id=e.user_id)) then raise exception 'Reapplying migration changed rewards';end if;
 if (select count(*) from public.bf_inbox_messages where request_payload->>'type'='account_level_coin_backpay')<>7 then raise exception 'Reapplying migration duplicated or expanded backpay messages';end if;
 if (select notified_users from public.bf_level_coin_backpay_runs where upgrade_key='progressive_100')<>7 then raise exception 'Backpay run receipt incorrect';end if;
 raise notice 'PASS: migration replay grants no extra coins or messages and excludes later joiners.';
end $repeat$;
