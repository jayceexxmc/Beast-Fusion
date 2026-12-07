-- Stage migration 776 and this test in one rolled-back transaction.
-- The runner snapshots odds and receipts into fakimal_v7_*_before first.
do $test$
begin
  if exists(select 1 from fakimal_v7_odds_before b
    left join public.bf_fakimal_pack_odds o using(user_id)
    where o.denominator is distinct from greatest(7,b.denominator)) then
    raise exception 'Existing earned odds were lost';
  end if;
  if exists(select 1 from fakimal_v7_receipts_before b
    left join public.bf_fakimal_pack_purchases p using(user_id,request_id)
    where to_jsonb(p)-'numerator' is distinct from b.receipt or p.numerator<>1) then
    raise exception 'Historical receipt odds changed';
  end if;
end
$test$;

-- Only force the exact jackpot denominator under test. Other game randomness
-- remains valid; all function overrides and reward writes roll back.
create or replace function public.bf_random_int(p_limit integer)
returns integer language plpgsql set search_path=public,pg_temp as $$
declare v_bytes bytea; v_number bigint;
begin
  if p_limit<=0 then raise exception 'Invalid random limit'; end if;
  if p_limit=100 then return 0; end if; -- force the weighted Fakimal outcome
  if p_limit=nullif(current_setting('test.fakimal_limit',true),'')::integer then
    return current_setting('test.fakimal_roll')::integer;
  end if;
  v_bytes:=public.bf_random_bytes(4);
  v_number:=get_byte(v_bytes,0)::bigint*16777216+get_byte(v_bytes,1)::bigint*65536
    +get_byte(v_bytes,2)::bigint*256+get_byte(v_bytes,3);
  return mod(v_number,p_limit)::integer;
end
$$;

do $test$
declare
  v_user uuid:='77600000-0000-0000-0000-000000000001';
  v_result jsonb; v_retry jsonb; v_request uuid; v_currency text;
  v_cost integer; v_before bigint; v_rejected boolean;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,'fakimal-seven-chances@game.test','{"username":"Fakimal Odds Test"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,100000)
    on conflict(user_id) do update set balance=excluded.balance;
  insert into public.bf_care_decathlon_medals(user_id,balance) values(v_user,10000)
    on conflict(user_id) do update set balance=excluded.balance;
  insert into public.bf_trophy_wars_gems(user_id,balance) values(v_user,2000)
    on conflict(user_id) do update set balance=excluded.balance;
  insert into public.bf_fakimal_rogue_progress(user_id,total_rp_earned,rp_toward_pack,packs_ready)
  values(v_user,5000,0,5) on conflict(user_id) do update set packs_ready=5;
  if (public.bf_fakimal_shop_state()->>'unique_available')::integer<3 then
    raise exception 'Fixture requires three unclaimed unique designs; no writes will be committed';
  end if;
  assert (public.bf_fakimal_shop_state()->>'numerator')::integer=7;
  assert (public.bf_fakimal_shop_state()->>'denominator')::integer=7777;

  -- Stale clients and a false offer acknowledgement cannot debit or roll.
  select balance into v_before from public.bf_wallets where user_id=v_user;
  v_rejected:=false;
  begin perform public.bf_buy_fakimal_pack(gen_random_uuid(),'coins');
  exception when raise_exception then v_rejected:=position('updated shop' in sqlerrm)>0; end;
  assert v_rejected, 'Old checkout did not request an update';
  v_rejected:=false;
  begin perform public.bf_buy_fakimal_pack(gen_random_uuid(),'coins',1);
  exception when raise_exception then v_rejected:=position('updated shop' in sqlerrm)>0; end;
  assert v_rejected, 'Incorrect numerator acknowledgement was accepted';
  assert (select balance from public.bf_wallets where user_id=v_user)=v_before;

  -- Zero-based random values 0..6 win; value 7 must miss at 7/7777.
  perform set_config('test.fakimal_limit','7777',true);
  perform set_config('test.fakimal_roll','7',true);
  for v_currency,v_cost in select * from(values('coins',5000),('medals',1000),('gems',200),('rp',0))p(currency,cost)
  loop
    insert into public.bf_fakimal_pack_odds(user_id,denominator) values(v_user,7777)
      on conflict(user_id) do update set denominator=7777;
    v_request:=gen_random_uuid();
    v_result:=public.bf_buy_fakimal_pack(v_request,v_currency,7);
    assert (v_result#>>'{purchase,numerator}')::integer=7;
    assert (v_result#>>'{purchase,denominator}')::integer=7777;
    assert not (v_result#>>'{purchase,jackpot}')::boolean, 'Random value 7 must miss';
    assert (v_result#>>'{purchase,cost}')::integer=v_cost;
    assert (v_result#>>'{state,denominator}')::integer=(case when v_currency='rp' then 7677 else 7727 end);
    v_retry:=public.bf_buy_fakimal_pack(v_request,v_currency,7);
    assert v_retry->'purchase'=v_result->'purchase', 'Retry changed a saved roll';
    assert v_retry->'state'=v_result->'state', 'Retry changed wallet, progress or odds';
    if v_currency='coins' then
      assert (select amount from public.bf_coin_events where user_id=v_user and event_key='fakimal-pack:'||v_request::text)=-5000;
    end if;
  end loop;

  for v_cost in 0..1 loop
    update public.bf_fakimal_pack_odds set denominator=7777 where user_id=v_user;
    perform set_config('test.fakimal_roll',case when v_cost=0 then '0' else '6' end,true);
    v_result:=public.bf_buy_fakimal_pack(gen_random_uuid(),'coins',7);
    assert (v_result#>>'{purchase,jackpot}')::boolean, 'Early drop failed at a winning boundary';
    assert (v_result#>>'{state,denominator}')::integer=7777, 'Jackpot did not reset to 7/7777';
  end loop;

  update public.bf_fakimal_pack_odds set denominator=27 where user_id=v_user;
  perform public.bf_fakimal_reduce_odds(v_user,'test:seven-chance-floor',50);
  assert (public.bf_fakimal_shop_state()->>'denominator')::integer=7, 'Odds did not stop at 7/7';
  perform public.bf_fakimal_reduce_odds(v_user,'test:seven-chance-floor',50);
  assert (public.bf_fakimal_shop_state()->>'denominator')::integer=7;
  perform set_config('test.fakimal_limit','7',true);
  perform set_config('test.fakimal_roll','6',true);
  v_result:=public.bf_buy_fakimal_pack(gen_random_uuid(),'rp',7);
  assert (v_result#>>'{purchase,jackpot}')::boolean, '7/7 was not guaranteed';
  assert (v_result#>>'{purchase,denominator}')::integer=7;
  assert (v_result#>>'{state,denominator}')::integer=7777;
  assert has_function_privilege('authenticated','public.bf_buy_fakimal_pack(uuid,text,integer)','execute');
  assert not has_function_privilege('anon','public.bf_buy_fakimal_pack(uuid,text,integer)','execute');
end
$test$;

select set_config('test.fakimal_limit','7777',true),set_config('test.fakimal_roll','7',true);
set local role authenticated;
do $test$
begin
  assert (public.bf_buy_fakimal_pack(gen_random_uuid(),'coins',7)#>>'{purchase,numerator}')::integer=7;
end
$test$;
reset role;
