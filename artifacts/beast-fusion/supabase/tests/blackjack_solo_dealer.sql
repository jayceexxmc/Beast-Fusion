begin;
do $$
declare
  player uuid := 'b1620000-0000-0000-0000-000000000001';
  v_room_id uuid;
begin
  insert into auth.users(id,email,raw_user_meta_data)
    values(player,'blackjack-solo@game.test','{"username":"SoloDealerQA"}');
  perform set_config('request.jwt.claim.sub', player::text, true);
  perform public.bf_credit_coins(player, 'blackjack-solo-test:'||player, 'match', 100, '{}');

  v_room_id := public.bf_mini_lobby('create', '{"game":"blackjack","capacity":1}');
  if not exists (
    select 1 from public.bf_mini_rooms
    where id=v_room_id and game='blackjack' and capacity=1 and status='waiting'
  ) then raise exception 'Solo Blackjack room was not created'; end if;
  if (select count(*) from public.bf_mini_seats s where s.room_id=v_room_id and not s.is_bot) <> 1
    or exists(select 1 from public.bf_mini_seats s where s.room_id=v_room_id and s.is_bot) then
    raise exception 'Solo Blackjack must contain exactly one human and no bot seats';
  end if;

  perform public.bf_mini_lobby('ready', jsonb_build_object('room_id',v_room_id,'bet',10));
  perform public.bf_mini_lobby('start', jsonb_build_object('room_id',v_room_id));
  if not exists(select 1 from public.bf_mini_rooms where id=v_room_id and status='preparing') then
    raise exception 'Solo Blackjack did not start';
  end if;
  if (select balance from public.bf_wallets where user_id=player) <> 90 then
    raise exception 'Solo Blackjack did not debit exactly the selected wager';
  end if;
  raise notice 'PASS: Solo Blackjack creates, readies and starts with one human seat and no bots.';
end;
$$;
rollback;
