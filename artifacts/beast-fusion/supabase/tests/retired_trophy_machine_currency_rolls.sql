\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_retired_machine uuid:=gen_random_uuid();
  v_active_machine uuid:=gen_random_uuid();
  v_retired_trophy uuid:=gen_random_uuid();
  v_active_trophy uuid:=gen_random_uuid();
  v_gem_request uuid:=gen_random_uuid();
  v_medal_request uuid:=gen_random_uuid();
  v_retry jsonb;
  v_first jsonb;
  v_coin_result jsonb;
  v_snapshot jsonb;
  v_page jsonb;
  v_coin_before bigint;
  v_blocked boolean:=false;
  v_mismatch_blocked boolean:=false;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,v_user::text||'@retired-trophy.test','{"username":"RetiredTrophyQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  perform public.bf_trophy_set_spotlight_enabled(false);

  insert into public.bf_wallets(user_id,balance,updated_at)
  values(v_user,12000,clock_timestamp())
  on conflict(user_id) do update set balance=excluded.balance,updated_at=clock_timestamp();
  insert into public.bf_trophy_wars_gems(user_id,balance)
  values(v_user,50) on conflict(user_id) do update set balance=excluded.balance;
  insert into public.bf_care_decathlon_medals(user_id,balance)
  values(v_user,100) on conflict(user_id) do update set balance=excluded.balance;

  insert into public.bf_trophy_machines(id,name,roll_cost,image_path,active,sort_order)
  values
    (v_retired_machine,'Retired QA Machine '||left(v_retired_machine::text,8),2000,null,false,990),
    (v_active_machine,'Active QA Machine '||left(v_active_machine::text,8),2500,null,true,991);
  insert into public.bf_trophy_catalog(id,name,image_path,active,is_public,machine_id)
  values
    (v_retired_trophy,'Retired QA Trophy','catalog/retired-qa-trophy.png',true,true,v_retired_machine),
    (v_active_trophy,'Active QA Trophy','catalog/active-qa-trophy.png',true,true,v_active_machine);

  select balance into v_coin_before from public.bf_wallets where user_id=v_user;
  v_snapshot:=public.bf_trophy_shop_snapshot();
  assert (v_snapshot->>'gems_balance')::bigint=50,'The Shop snapshot should expose the gem balance';
  assert (v_snapshot->>'medals_balance')::bigint=100,'The Shop snapshot should expose the medal balance';
  assert exists (
    select 1 from jsonb_array_elements(v_snapshot->'machines') machine
    where machine->>'id'=v_retired_machine::text and machine->>'active'='false'
  ),'Retired machines should remain visible in the Shop snapshot';

  v_page:=public.bf_trophy_machine_prize_page(v_retired_machine,0);
  assert (v_page->>'total_count')::integer=1
    and v_page #>> '{items,0,id}'=v_retired_trophy::text,
    'Players should be able to view the prize list for a retired machine';

  v_first:=public.bf_trophy_buy_retired(v_gem_request,v_retired_machine,'gems');
  assert v_first->>'payment_currency'='gems'
    and (v_first->>'payment_amount')::integer=50
    and (v_first->>'gems_remaining')::bigint=0,
    'A retired-machine gem roll should spend exactly 50 gems';
  assert v_first #>> '{trophy,id}'=v_retired_trophy::text,
    'A retired-machine roll should draw from its own catalog';
  assert (select balance=v_coin_before from public.bf_wallets where user_id=v_user),
    'A retired-machine gem roll must not spend coins';
  assert (select balance=0 from public.bf_trophy_wars_gems where user_id=v_user),
    'The gem balance should be reduced by the exact roll cost';
  assert (select count(*)=1 from public.bf_trophy_currency_events
    where user_id=v_user and request_id=v_gem_request and currency='gems' and amount=-50),
    'A gem debit should have one auditable currency receipt';

  v_retry:=public.bf_trophy_buy_retired(v_gem_request,v_retired_machine,'gems');
  assert v_retry->>'already_applied'='true'
    and (v_retry-'already_applied')=(v_first-'already_applied'),
    'Retrying a retired-machine roll should recover its original receipt';
  assert (select balance=0 from public.bf_trophy_wars_gems where user_id=v_user)
    and (select sum(quantity)=1 from public.bf_player_trophies where user_id=v_user),
    'A retry must neither charge again nor grant a duplicate trophy';

  begin
    perform public.bf_trophy_buy_retired(v_gem_request,v_retired_machine,'medals');
  exception when others then
    if sqlerrm like 'This Trophy Machine request was already used%' then
      v_mismatch_blocked:=true;
    else
      raise;
    end if;
  end;
  assert v_mismatch_blocked,'A retry cannot switch its payment currency';

  v_retry:=public.bf_trophy_buy_retired(v_medal_request,v_retired_machine,'medals');
  assert v_retry->>'payment_currency'='medals'
    and (v_retry->>'payment_amount')::integer=100
    and (v_retry->>'medals_remaining')::bigint=0,
    'A retired-machine medal roll should spend exactly 100 medals';
  assert (select balance=0 from public.bf_care_decathlon_medals where user_id=v_user),
    'The medal balance should be reduced by the exact roll cost';

  begin
    perform public.bf_trophy_buy_retired(gen_random_uuid(),v_retired_machine,'gems');
  exception when others then
    if sqlerrm like 'You need 50 gems to roll on a retired Trophy Machine%' then
      v_blocked:=true;
    else
      raise;
    end if;
  end;
  assert v_blocked,'A retired-machine roll should reject insufficient gems';
  assert (select balance=0 from public.bf_trophy_wars_gems where user_id=v_user),
    'A rejected retired-machine roll must not debit the currency balance';

  v_blocked:=false;
  begin
    perform public.bf_trophy_buy(gen_random_uuid(),v_retired_machine);
  exception when others then
    if sqlerrm like 'This Trophy Machine is no longer available%' then
      v_blocked:=true;
    else
      raise;
    end if;
  end;
  assert v_blocked,'The coin-roll RPC must reject a retired machine';
  v_coin_result:=public.bf_trophy_buy(gen_random_uuid(),v_active_machine);
  assert v_coin_result #>> '{trophy,id}'=v_active_trophy::text
    and v_coin_result->>'coins_remaining'='9500',
    'An active machine should keep its configured coin price and normal prize pool';
  assert (select balance=9500 from public.bf_wallets where user_id=v_user),
    'The active-machine coin roll should still debit its configured price';
end
$test$;

rollback;
