begin;
-- Transaction-only clock substitute: never commit this test.
create or replace function public.bf_is_double_reward_weekend(p_at timestamptz default clock_timestamp())
returns boolean language sql stable set search_path=pg_catalog,pg_temp
as $$ select current_setting('bf.test_weekend',true)='true' $$;

insert into auth.users(id,email,raw_user_meta_data)
values ('46500000-0000-0000-0000-000000000001','inbox-fixed@game.test','{"username":"InboxFixedTest"}');

do $test$
declare
  v_user uuid := '46500000-0000-0000-0000-000000000001';
  v_message uuid;
  v_before bigint;
  v_after bigint;
  v_result jsonb;
  v_weekend boolean;
begin
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id) values(v_user) on conflict(user_id) do nothing;
  foreach v_weekend in array array[false,true] loop
    perform set_config('bf.test_weekend',v_weekend::text,true);
    insert into public.bf_inbox_messages(
      sender_id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload
    ) values (
      v_user,'Test sender',gen_random_uuid(),'player',v_user,'Fixed gift','Test',
      '[{"kind":"coins","name":"Coins","quantity":123}]'::jsonb,'{}'::jsonb
    ) returning id into v_message;
    insert into public.bf_inbox_recipients(user_id,message_id) values(v_user,v_message);
    select coalesce(balance,0) into v_before from public.bf_wallets where user_id=v_user;
    v_result := public.bf_inbox_claim(v_message);
    select balance into v_after from public.bf_wallets where user_id=v_user;
    assert v_after-v_before=123, 'Inbox gift must pay exactly its listed coins on any day';
    assert exists(select 1 from public.bf_coin_events
      where user_id=v_user and details->>'message_id'=v_message::text
        and amount=123 and details->>'fixed_coin_reward'='true'
        and not (details ? 'weekend_reward_multiplier')),
      'The ledger must record the fixed gift amount without a weekend multiplier';
    assert (v_result->'gifts'->0->>'quantity')::integer=123, 'Receipt must match credited coins';
    v_result := public.bf_inbox_claim(v_message);
    assert v_result->>'already_applied'='true', 'Retries must return the existing receipt';
    assert (select balance=v_after from public.bf_wallets where user_id=v_user),
      'Repeated claims must not pay twice';
    perform public.bf_credit_coins(v_user,'game-test:'||v_weekend::text,'minigame',100,'{}');
    assert (select balance-v_after=case when v_weekend then 200 else 100 end
      from public.bf_wallets where user_id=v_user),
      'Normal gameplay coins must retain the weekend multiplier';
  end loop;
  raise notice 'PASS: Inbox gifts pay listed amounts on weekdays/weekends, retries are safe, gameplay still doubles.';
end;
$test$;
rollback;
