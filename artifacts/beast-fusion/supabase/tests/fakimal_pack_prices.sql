begin;
do $test$
declare
  v_user uuid:='75100000-0000-0000-0000-000000000001';
  v_state jsonb;
  v_result jsonb;
  v_currency text;
  v_cost integer;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,'fakimal-pack-prices@game.test','{"username":"Fakimal Price Test"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,5000)
    on conflict(user_id) do update set balance=excluded.balance;
  insert into public.bf_care_decathlon_medals(user_id,balance) values(v_user,1000);
  insert into public.bf_trophy_wars_gems(user_id,balance) values(v_user,200);
  insert into public.bf_fakimal_catalog(
    name,element,power,rarity,complex_ability_id,image_path,created_by,create_request
  ) values(
    'Fakimal pack price fixture','Air',4,'rare','agile','test/fakimal-pack-price.webp',v_user,gen_random_uuid()
  );

  v_state:=public.bf_fakimal_shop_state();
  assert v_state->'prices'=jsonb_build_object('coins',5000,'medals',1000,'gems',200,'rp',0),
    'Shop display prices must show 5,000 coins, 1,000 medals, and 200 gems';

  for v_currency,v_cost in
    select * from (values ('coins',5000),('medals',1000),('gems',200)) as prices(currency,cost)
  loop
    v_result:=public.bf_buy_fakimal_pack(gen_random_uuid(),v_currency);
    assert (v_result#>>'{purchase,cost}')::integer=v_cost,
      'The purchase receipt must record the displayed price';
    if v_currency='coins' then
      assert (v_result#>>'{state,balances,coins}')::integer=0;
    elsif v_currency='medals' then
      assert (v_result#>>'{state,balances,medals}')::integer=0;
    else
      assert (v_result#>>'{state,balances,gems}')::integer=0;
    end if;
  end loop;
  raise notice 'PASS: Fakimal packs cost 5,000 coins, 1,000 medals, or 200 gems, and charge those exact amounts.';
end
$test$;
rollback;
