-- Rollback-only regression for the new price and unchanged purchase receipts.
begin;
do $$
declare v_user uuid:='78100000-0000-4000-8000-000000000081';
begin
  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'fakimal-price@game.test','{"username":"Fakimal Price QA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,5000)
    on conflict(user_id) do update set balance=5000;
end $$;
set local role authenticated;
set local statement_timeout='8s';
do $$
declare
  v_request uuid:=gen_random_uuid();
  v_first jsonb;
  v_retry jsonb;
  v_state jsonb:=public.bf_fakimal_shop_state();
begin
  assert (v_state#>>'{prices,coins}')::integer=2500,'Wrong coin display price';
  assert (v_state#>>'{prices,medals}')::integer=1000,'Medal price changed';
  assert (v_state#>>'{prices,gems}')::integer=200,'Gem price changed';
  v_first:=public.bf_buy_fakimal_pack(v_request,'coins',7);
  v_retry:=public.bf_buy_fakimal_pack(v_request,'coins',7);
  assert v_first->'purchase'=v_retry->'purchase','Replay changed the saved reward';
  assert (select balance from public.bf_wallets where user_id=auth.uid())=2500,
    'Purchase or retry deducted the wrong amount';
end $$;
reset role;
do $$
begin
  assert (select count(*)=1 and min(cost)=2500 from public.bf_fakimal_pack_purchases
    where user_id='78100000-0000-4000-8000-000000000081'),
    'Wrong saved purchase cost or duplicate receipt';
end $$;
rollback;
