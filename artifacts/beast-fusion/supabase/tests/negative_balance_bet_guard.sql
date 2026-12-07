\set ON_ERROR_STOP on
begin;

do $test$
declare
  negative_youknow uuid:=gen_random_uuid();
  host_id uuid:=gen_random_uuid();
  guest_id uuid:=gen_random_uuid();
  blackjack_id uuid:=gen_random_uuid();
  pit_negative_id uuid:=gen_random_uuid();
  pit_zero_id uuid:=gen_random_uuid();
  room_id uuid;
  room_code text;
  blocked boolean;
  fight_id uuid;
  fighter_identity text;
  bet_result jsonb;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values
    (negative_youknow,'negative-yk-'||left(negative_youknow::text,8)||'@game.test',jsonb_build_object('username','NegYK'||left(negative_youknow::text,6))),
    (host_id,'bet-host-'||left(host_id::text,8)||'@game.test',jsonb_build_object('username','BetHost'||left(host_id::text,6))),
    (guest_id,'bet-guest-'||left(guest_id::text,8)||'@game.test',jsonb_build_object('username','BetGuest'||left(guest_id::text,6))),
    (blackjack_id,'negative-bj-'||left(blackjack_id::text,8)||'@game.test',jsonb_build_object('username','NegBJ'||left(blackjack_id::text,6))),
    (pit_negative_id,'negative-pit-'||left(pit_negative_id::text,8)||'@game.test',jsonb_build_object('username','NegPit'||left(pit_negative_id::text,6))),
    (pit_zero_id,'zero-pit-'||left(pit_zero_id::text,8)||'@game.test',jsonb_build_object('username','ZeroPit'||left(pit_zero_id::text,6)));

  insert into public.bf_wallets(user_id,balance)
  values
    (negative_youknow,-1),
    (host_id,0),
    (guest_id,0),
    (blackjack_id,-1),
    (pit_negative_id,-1),
    (pit_zero_id,0);

  perform set_config('request.jwt.claim.sub',negative_youknow::text,true);
  room_id:=public.bf_mini_lobby('create',jsonb_build_object('game','youknow','capacity',2));
  blocked:=false;
  begin
    perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',room_id));
  exception when others then
    if sqlerrm not ilike '%negative coin balance%' then raise; end if;
    blocked:=true;
  end;
  assert blocked, 'A negative-balance YouKnow player must not ready a wager';

  perform set_config('request.jwt.claim.sub',host_id::text,true);
  room_id:=public.bf_mini_lobby('create',jsonb_build_object('game','youknow','capacity',2));
  select code into room_code from public.bf_mini_rooms where id=room_id;
  perform set_config('request.jwt.claim.sub',guest_id::text,true);
  perform public.bf_mini_lobby('join',jsonb_build_object('code',room_code));
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',room_id));
  perform set_config('request.jwt.claim.sub',guest_id::text,true);
  perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',room_id));
  update public.bf_wallets set balance=-1 where user_id=guest_id;
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  blocked:=false;
  begin
    perform public.bf_mini_lobby('start',jsonb_build_object('room_id',room_id));
  exception when others then
    if sqlerrm not ilike '%nonnegative coin balance%' then raise; end if;
    blocked:=true;
  end;
  assert blocked, 'A YouKnow room must not start after a ready player becomes negative';
  update public.bf_wallets set balance=0 where user_id=guest_id;
  perform public.bf_mini_lobby('start',jsonb_build_object('room_id',room_id));
  assert (select status='preparing' from public.bf_mini_rooms where id=room_id),
    'Players at zero coins may still start YouKnow';

  perform set_config('request.jwt.claim.sub',blackjack_id::text,true);
  room_id:=public.bf_mini_lobby('create',jsonb_build_object('game','blackjack','capacity',1));
  blocked:=false;
  begin
    perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',room_id,'bet',10));
  exception when others then
    if sqlerrm not ilike '%negative coin balance%' then raise; end if;
    blocked:=true;
  end;
  assert blocked, 'A negative-balance Blackjack player must not ready a wager';
  update public.bf_wallets set balance=0 where user_id=blackjack_id;
  perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',room_id,'bet',10));
  perform public.bf_mini_lobby('start',jsonb_build_object('room_id',room_id));
  assert (select balance=-10 from public.bf_wallets where user_id=blackjack_id),
    'A player at zero coins may place a wager and the existing debt behavior remains intact';

  perform public.bf_gladiator_advance();
  select id,fighter_a->>'identity'
  into fight_id,fighter_identity
  from public.bf_gladiator_fights
  where hour_start<=clock_timestamp()
    and hour_start+interval '1 hour'>clock_timestamp()
    and status='open'
  order by hour_start desc
  limit 1;
  assert fight_id is not null and fighter_identity is not null,
    'A current Gladiator Pit fight must be available for wager checks';

  perform set_config('request.jwt.claim.sub',pit_negative_id::text,true);
  blocked:=false;
  begin
    perform public.bf_gladiator_action('bet',jsonb_build_object(
      'request_id',gen_random_uuid(),'wager',1,'fighter_identity',fighter_identity
    ));
  exception when others then
    if sqlerrm not ilike '%negative coin balance%' then raise; end if;
    blocked:=true;
  end;
  assert blocked, 'A negative-balance player must not place a Gladiator Pit wager';

  perform set_config('request.jwt.claim.sub',pit_zero_id::text,true);
  bet_result:=public.bf_gladiator_action('bet',jsonb_build_object(
    'request_id',gen_random_uuid(),'wager',1,'fighter_identity',fighter_identity
  ));
  assert bet_result->>'status'='open',
    'A player at zero coins may place a Gladiator Pit wager';
end
$test$;

rollback;
