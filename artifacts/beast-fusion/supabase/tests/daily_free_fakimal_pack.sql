-- Run inside a rolled-back transaction, after migration 778.
create or replace function public.bf_random_int(p_limit integer)
returns integer language plpgsql set search_path=public,pg_temp as $$
declare v_bytes bytea; v_number bigint;
begin
  if p_limit=100 then return 0; end if; -- force the weighted Fakimal outcome
  if p_limit=7777 then return 7; end if; -- deterministic ordinary drop at base odds
  if p_limit<=0 then raise exception 'Invalid random limit'; end if;
  v_bytes:=public.bf_random_bytes(4);
  v_number:=get_byte(v_bytes,0)::bigint*16777216+get_byte(v_bytes,1)::bigint*65536
    +get_byte(v_bytes,2)::bigint*256+get_byte(v_bytes,3);
  return mod(v_number,p_limit)::integer;
end $$;

do $test$
declare
  v_user uuid:='77800000-0000-0000-0000-000000000001';
  v_other uuid:='77800000-0000-0000-0000-000000000002';
  v_request uuid:=gen_random_uuid();
  v_result jsonb; v_retry jsonb; v_state jsonb; v_rejected boolean;
  v_copies integer; v_before timestamptz; v_after timestamptz; v_balance bigint;
begin
  assert not has_function_privilege('anon','public.bf_buy_fakimal_pack(uuid,text,integer)','execute');
  assert not has_table_privilege('authenticated','public.bf_fakimal_pack_purchases','insert');
  insert into auth.users(id,email,raw_user_meta_data) values
    (v_user,'daily-fakimal@game.test','{"username":"Daily Fakimal Test"}'),
    (v_other,'daily-fakimal-other@game.test','{"username":"Other Daily Test"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,0)
    on conflict(user_id) do update set balance=0;
  v_state:=public.bf_fakimal_shop_state();
  assert (v_state#>>'{daily_free,available}')::boolean,'First claim should be available immediately';
  assert v_state#>>'{daily_free,ready_at}' is null;
  assert (v_state->>'regular_available')::integer>0,'Test requires ordinary catalog';

  v_before:=clock_timestamp()+interval '24 hours';
  v_result:=public.bf_buy_fakimal_pack(v_request,'free',7);
  v_after:=clock_timestamp()+interval '24 hours';
  assert v_result#>>'{purchase,currency}'='free';
  assert (v_result#>>'{purchase,cost}')::integer=0;
  assert (v_result#>>'{purchase,numerator}')::integer=7;
  assert not (v_result#>>'{purchase,jackpot}')::boolean;
  assert (v_result#>>'{state,denominator}')::integer=7727,'Free miss must improve odds by 50';
  assert not (v_result#>>'{state,daily_free,available}')::boolean;
  assert (v_result#>>'{state,daily_free,ready_at}')::timestamptz between v_before and v_after;
  assert (select balance from public.bf_wallets where user_id=v_user)=0,'Free pack spent coins';
  assert not exists(select 1 from public.bf_coin_events where user_id=v_user and event_key='fakimal-pack:'||v_request);
  assert not exists(select 1 from public.bf_fakimal_rogue_progress where user_id=v_user),'Free pack used RP progress';
  select copies into v_copies from public.cards where id=(v_result#>>'{purchase,card,id}')::uuid;
  v_retry:=public.bf_buy_fakimal_pack(v_request,'free',7);
  assert v_retry=v_result,'Retry must recover identical reward, cooldown and odds';
  assert (select copies from public.cards where id=(v_result#>>'{purchase,card,id}')::uuid)=v_copies;

  v_rejected:=false;
  begin perform public.bf_buy_fakimal_pack(gen_random_uuid(),'free',7);
  exception when raise_exception then v_rejected:=position('not ready yet' in sqlerrm)>0; end;
  assert v_rejected,'Second daily claim was allowed';
  assert (select count(*) from public.bf_fakimal_pack_purchases where user_id=v_user)=1;
  v_rejected:=false;
  begin perform public.bf_buy_fakimal_pack(v_request,'coins',7);
  exception when raise_exception then v_rejected:=position('different currency' in sqlerrm)>0; end;
  assert v_rejected,'A free request could be reused for another payment';

  -- A different player has an independent free claim.
  perform set_config('request.jwt.claim.sub',v_other::text,true);
  perform public.initialize_profile();
  assert (public.bf_fakimal_shop_state()#>>'{daily_free,available}')::boolean;
  perform public.bf_buy_fakimal_pack(gen_random_uuid(),'free',7);
  perform set_config('request.jwt.claim.sub',v_user::text,true);

  -- Paid purchases remain separate and still cost 5,000.
  update public.bf_wallets set balance=5000 where user_id=v_user;
  v_result:=public.bf_buy_fakimal_pack(gen_random_uuid(),'coins',7);
  assert (v_result#>>'{purchase,cost}')::integer=5000;
  assert (select amount from public.bf_coin_events where user_id=v_user
    and event_key='fakimal-pack:'||(v_result#>>'{purchase,request_id}'))=-5000;
  assert not (public.bf_fakimal_shop_state()#>>'{daily_free,available}')::boolean;

  -- Cooldown is a rolling 24 hours, not a UTC/Eastern midnight reset.
  update public.bf_fakimal_pack_purchases set created_at=clock_timestamp()-interval '23 hours 59 minutes'
    where user_id=v_user and currency='free';
  assert not (public.bf_fakimal_shop_state()#>>'{daily_free,available}')::boolean;
  update public.bf_fakimal_pack_purchases set created_at=clock_timestamp()-interval '24 hours 1 second'
    where user_id=v_user and currency='free';
  assert (public.bf_fakimal_shop_state()#>>'{daily_free,available}')::boolean;
  -- Guaranteed 7/7 free rolls use the same exclusive jackpot/reset path.
  assert (public.bf_fakimal_shop_state()->>'unique_available')::integer>0,'Test requires an unclaimed 1/1';
  update public.bf_fakimal_pack_odds set denominator=7 where user_id=v_user;
  select balance into v_balance from public.bf_wallets where user_id=v_user;
  v_result:=public.bf_buy_fakimal_pack(gen_random_uuid(),'free',7);
  assert (v_result#>>'{purchase,jackpot}')::boolean;
  assert v_result#>>'{purchase,card,rarity}'='one_of_one';
  assert (v_result#>>'{state,denominator}')::integer=7777;
  assert exists(select 1 from public.bf_fakimal_unique_claims
    where catalog_id=(select fakimal_catalog_id from public.cards where id=(v_result#>>'{purchase,card,id}')::uuid));
  -- Collection XP can legitimately grant level-up coins alongside the card.
  assert (select balance from public.bf_wallets where user_id=v_user)>=v_balance;
end $test$;
