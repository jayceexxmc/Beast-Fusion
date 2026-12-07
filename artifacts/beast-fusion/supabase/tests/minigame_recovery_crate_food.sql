\set ON_ERROR_STOP on
begin;
do $$ begin if current_database()<>'beast_fusion_test' then raise exception 'Disposable test DB required'; end if; end $$;
do $test$
declare u uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); rid uuid; found_room jsonb;
 game text; req uuid; r jsonb; again jsonb; initial_food integer; initial_coins bigint; drop_food integer;
 denied boolean;
begin
 insert into auth.users(id,email,raw_user_meta_data) values(u,'recovery@game.test','{"username":"RecoveryRanger"}'),
 (other,'other-recovery@game.test','{"username":"OtherRecoveryRanger"}');
 perform set_config('request.jwt.claim.sub',u::text,true);
 assert public.bf_mini_current()->'room'='null'::jsonb;
 foreach game in array array['war','youknow','blackjack'] loop
  rid:=public.bf_mini_lobby('create',jsonb_build_object('game',game,'capacity',2));
  found_room:=public.bf_mini_current()->'room';
  assert found_room->>'id'=rid::text and found_room->>'game'=game;
  assert not(found_room ? 'state') and not(found_room ? 'invite_token');
  denied:=false;
  begin perform public.bf_mini_lobby('create',jsonb_build_object('game',game)); exception when others then denied:=true; end;
  assert denied;
  perform set_config('request.jwt.claim.sub',other::text,true);
  assert public.bf_mini_current()->'room'='null'::jsonb;
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.bf_mini_lobby('leave',jsonb_build_object('room_id',rid));
  assert public.bf_mini_current()->'room'='null'::jsonb;
 end loop;
 rid:=public.bf_mini_lobby('create','{"game":"war","capacity":2}');
 update public.bf_mini_rooms set status='active' where id=rid;
 assert public.bf_mini_current()->'room'->>'id'=rid::text;
 perform public.bf_mini_lobby('leave',jsonb_build_object('room_id',rid));
 assert public.bf_mini_current()->'room'='null'::jsonb;
 assert(select forfeited and control_bot from public.bf_mini_seats where room_id=rid and user_id=u);
 rid:=public.bf_mini_lobby('create','{"game":"youknow","capacity":2}');
 update public.bf_mini_rooms set expires_at=now()-interval '1 second' where id=rid;
 assert public.bf_mini_current()->'room'='null'::jsonb;
 perform public.bf_care_state();
 perform public.bf_credit_coins(u,'food-test','care',1000,'{}');
 for i in 1..5 loop
  select food into initial_food from public.bf_care_wallets where user_id=u;
  select balance into initial_coins from public.bf_wallets where user_id=u;
  req:=gen_random_uuid();
  r:=public.bf_economy_action('buy_crate',jsonb_build_object('crate','wild','request_id',req));
  drop_food:=(r->'opening'->>'food')::integer;
  assert drop_food between 1 and 10;
  assert(select food=initial_food+drop_food from public.bf_care_wallets where user_id=u);
  again:=public.bf_economy_action('buy_crate',jsonb_build_object('crate','wild','request_id',req));
  assert again->'opening'=r->'opening';
  assert(select food=initial_food+drop_food from public.bf_care_wallets where user_id=u);
  assert(select balance=initial_coins-(r->'opening'->>'cost')::integer from public.bf_wallets where user_id=u);
  assert exists(select 1 from jsonb_array_elements(again->'state'->'openings') item
    where item->>'id'=r->'opening'->>'id' and (item->>'food')::integer=drop_food);
 end loop;
 raise notice 'PASS: all-mode table recovery, private membership, expired lobbies, explicit forfeiture, guaranteed food and exactly-once retries/history.';
end $test$;
rollback;
