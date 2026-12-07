\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_machine_a uuid:=gen_random_uuid();
  v_machine_b uuid:=gen_random_uuid();
  v_trophy uuid:=gen_random_uuid();
  v_trophy_b uuid:=gen_random_uuid();
  v_request uuid:=gen_random_uuid();
  v_paid_a jsonb;
  v_paid_b jsonb;
  v_first jsonb;
  v_retry jsonb;
  v_second_machine jsonb;
  v_after_cooldown jsonb;
  v_state jsonb;
  v_machine_state jsonb;
  v_balance bigint;
  v_owned_count integer;
  v_blocked boolean:=false;
  v_wrong_machine_blocked boolean:=false;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,v_user::text||'@trophy-free-spin.test','{"username":"TrophyFreeSpinQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance,updated_at)
  values(v_user,12345,clock_timestamp())
  on conflict(user_id) do update set balance=excluded.balance,updated_at=clock_timestamp();
  select balance into v_balance from public.bf_wallets where user_id=v_user;

  insert into public.bf_trophy_machines(id,name,roll_cost,image_path,active,sort_order,created_at,updated_at)
  values
    (v_machine_a,'Free Spin QA A '||left(v_machine_a::text,8),2000,null,true,900,clock_timestamp(),clock_timestamp()),
    (v_machine_b,'Free Spin QA B '||left(v_machine_b::text,8),2500,null,true,901,clock_timestamp(),clock_timestamp());
  insert into public.bf_trophy_catalog(id,name,image_path,active,is_public,machine_id)
  values
    (v_trophy,'Free Spin QA Trophy A','catalog/free-spin-qa-a.png',true,true,v_machine_a),
    (v_trophy_b,'Free Spin QA Trophy B','catalog/free-spin-qa-b.png',true,true,v_machine_b);

  v_state:=public.bf_trophy_state();
  assert exists (
    select 1
    from jsonb_array_elements(v_state->'catalog') item
    where item->>'id'=v_trophy::text and item->>'machine_id'=v_machine_a::text
  ),'The public trophy state must include each trophy’s machine assignment';
  select item into v_machine_state
  from jsonb_array_elements(v_state->'machines') item
  where item->>'id'=v_machine_a::text;
  assert v_machine_state->>'free_spin_ready_at' is null,'An unused machine should have a free spin ready';

  v_first:=public.bf_trophy_free_roll(v_request,v_machine_a);
  assert v_first->>'free_spin'='true','The receipt must identify the free spin';
  assert v_first #>> '{trophy,id}'=v_trophy::text,'A free spin must draw only from its selected machine';
  assert (v_first->>'coins_remaining')::bigint=v_balance,'The free spin must report the unchanged wallet';
  assert (select balance=v_balance from public.bf_wallets where user_id=v_user),'The free spin must not spend coins';
  assert not exists(select 1 from public.bf_coin_events where user_id=v_user and event_key='trophy-machine:'||v_request::text),
    'The free spin must not create a paid-roll coin event';

  v_retry:=public.bf_trophy_free_roll(v_request,v_machine_a);
  assert v_retry->>'already_applied'='true','Retrying the same free-spin request must recover the original receipt';
  assert (v_retry-'already_applied')=(v_first-'already_applied'),'A free-spin retry must preserve its original result';
  select coalesce(sum(quantity),0) into v_owned_count from public.bf_player_trophies where user_id=v_user;
  assert v_owned_count=1,'Retrying a free spin must not grant a second trophy';

  v_state:=public.bf_trophy_state();
  select item into v_machine_state
  from jsonb_array_elements(v_state->'machines') item
  where item->>'id'=v_machine_a::text;
  assert (v_machine_state->>'free_spin_ready_at')::timestamptz>clock_timestamp()+interval '11 hours',
    'The first machine should show its 12-hour cooldown';

  begin
    perform public.bf_trophy_free_roll(gen_random_uuid(),v_machine_a);
  exception when others then
    if sqlerrm like 'A free spin is available every 12 hours%' then
      v_blocked:=true;
    else
      raise;
    end if;
  end;
  assert v_blocked,'A second machine-A free spin must be blocked during its cooldown';

  v_second_machine:=public.bf_trophy_free_roll(gen_random_uuid(),v_machine_b);
  assert v_second_machine->>'free_spin'='true','A different machine must have an independent free spin';
  assert v_second_machine #>> '{trophy,id}'=v_trophy_b::text,'A second machine must draw only from its own catalog';
  assert (select balance=v_balance from public.bf_wallets where user_id=v_user),'A free spin on another machine must not spend coins';

  v_paid_a:=public.bf_trophy_buy(gen_random_uuid(),v_machine_a);
  assert v_paid_a #>> '{trophy,id}'=v_trophy::text,'A paid roll must draw only from its selected machine';
  assert (v_paid_a->>'coins_remaining')::bigint=v_balance-2000,'A paid roll must use the selected machine price';
  v_paid_b:=public.bf_trophy_buy(gen_random_uuid(),v_machine_b);
  assert v_paid_b #>> '{trophy,id}'=v_trophy_b::text,'A paid roll on another machine must use only its own catalog';
  assert (v_paid_b->>'coins_remaining')::bigint=v_balance-4500,'Each machine must charge its own configured price';

  begin
    perform public.bf_trophy_free_roll(v_request,v_machine_b);
  exception when others then
    if sqlerrm like 'This free spin request was already used for another machine%' then
      v_wrong_machine_blocked:=true;
    else
      raise;
    end if;
  end;
  assert v_wrong_machine_blocked,'A request ID must not be replayed against another machine';

  update public.bf_trophy_free_rolls
  set claimed_at=clock_timestamp()-interval '12 hours 1 minute'
  where user_id=v_user and request_id=v_request;
  v_after_cooldown:=public.bf_trophy_free_roll(gen_random_uuid(),v_machine_a);
  assert v_after_cooldown->>'free_spin'='true','A machine must grant another free spin after 12 hours';
  assert (select balance=v_balance-4500 from public.bf_wallets where user_id=v_user),'A refreshed free spin must not change the balance left by the paid-roll checks';
  assert (select count(*)=2 from public.bf_trophy_free_rolls where user_id=v_user and machine_id=v_machine_a),
    'Each machine should keep its own claim history';
  assert (select count(*)=1 from public.bf_trophy_free_rolls where user_id=v_user and machine_id=v_machine_b),
    'Claiming one machine must not consume another machine’s free spin';
  assert has_function_privilege('authenticated','public.bf_trophy_free_roll(uuid,uuid)','EXECUTE'),
    'Authenticated players need access to the free-spin RPC';
  assert not has_table_privilege('authenticated','public.bf_trophy_free_rolls','SELECT'),
    'Players must not read or change free-spin cooldown records directly';
end
$test$;

rollback;
