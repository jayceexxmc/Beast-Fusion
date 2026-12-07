begin;
do $test$
declare
  uid uuid := gen_random_uuid();
  rid uuid;
  lobby_definition text;
  quick_definition text;
begin
  lobby_definition := pg_get_functiondef('public.bf_mini_lobby(text,jsonb)'::regprocedure);
  quick_definition := pg_get_functiondef('public.bf_mini_quick_start(uuid,boolean)'::regprocedure);
  assert (length(lobby_definition)-length(replace(lobby_definition,'balance>=500','')))/length('balance>=500')=3;
  assert position('balance>=1000' in lobby_definition)=0;
  assert position('requires at least 500 coins in your account' in lobby_definition)>0;
  assert position('balance>=500' in quick_definition)>0;
  assert position('balance>=1000' in quick_definition)=0;

  insert into auth.users(id,email,raw_user_meta_data)
  values(uid,uid::text||'@eight-stake.test',jsonb_build_object('username','EightStake'||left(uid::text,8)));
  perform set_config('request.jwt.claim.sub',uid::text,true);
  rid := public.bf_mini_lobby('create',jsonb_build_object('game','youknow','capacity',4,'mode','solo','coin_multiplier',1));
  insert into public.bf_wallets(user_id,balance) values(uid,499)
    on conflict(user_id) do update set balance=excluded.balance;

  begin
    perform public.bf_mini_lobby('set_stakes',jsonb_build_object('room_id',rid,'coin_multiplier',8));
    raise exception 'An account with 499 coins was allowed to set 8x stakes';
  exception when raise_exception then
    assert sqlerrm='8x YouKnow requires at least 500 coins in your account';
  end;

  update public.bf_wallets set balance=500 where user_id=uid;
  perform public.bf_mini_lobby('set_stakes',jsonb_build_object('room_id',rid,'coin_multiplier',8));
  perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',rid));
  assert (select coin_multiplier=8 and ready from public.bf_mini_seats where room_id=rid and user_id=uid);
  raise notice 'PASS: YouKnow 8x rejects 499 coins and accepts exactly 500.';
end
$test$;
rollback;
