begin;

insert into auth.users(id, email, raw_user_meta_data)
select ('f8160000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
  'public-match-' || n::text || '@game.test',
  jsonb_build_object('username', 'PublicMatch' || n::text)
from generate_series(1, 20) n
on conflict (id) do nothing;

do $$
declare
  user_id uuid;
  test_room_id uuid;
  first_room uuid;
  first_chess_room uuid;
  second_room uuid;
  private_room uuid;
  rematch_room uuid;
  rematch_partner uuid;
  match_payload jsonb;
  games text[] := array['chess', 'checkers', 'connect_four', 'blackjack', 'youknow'];
  game_value text;
  offset_value integer := 0;
  capacity_value integer;
  mode_value text;
begin
  foreach game_value in array games loop
    offset_value := offset_value + 1;
    user_id := ('f8160000-0000-0000-0000-' || lpad((offset_value * 2 - 1)::text, 12, '0'))::uuid;
    capacity_value := case when game_value in ('chess', 'checkers', 'connect_four') then 2 else 4 end;
    mode_value := 'solo';
    match_payload := jsonb_build_object(
      'game', game_value, 'mode', mode_value, 'capacity', capacity_value,
      'coin_multiplier', 1
    );
    if game_value = 'connect_four' then
      match_payload := match_payload || '{"connect_four_difficulty":"normal","connect_four_player_first":true}'::jsonb;
    end if;
    perform set_config('request.jwt.claim.sub', user_id::text, true);
    first_room := public.bf_mini_public_match(match_payload);

    -- Repeating the host request recovers the same room rather than opening a duplicate.
    assert public.bf_mini_public_match(match_payload) = first_room;
    if game_value = 'chess' then first_chess_room := first_room; end if;
    assert (select kind = 'public' from public.bf_mini_rooms where id = first_room);
    assert (select count(*) = 1 from public.bf_mini_seats s where s.room_id = first_room);

    -- A later player selecting the same public setup joins the open room.
    user_id := ('f8160000-0000-0000-0000-' || lpad((offset_value * 2)::text, 12, '0'))::uuid;
    perform set_config('request.jwt.claim.sub', user_id::text, true);
    second_room := public.bf_mini_public_match(match_payload);
    assert second_room = first_room, format('%s players did not share the open room', game_value);
    assert (select count(*) = 2 from public.bf_mini_seats s where s.room_id = first_room);
  end loop;

  -- YouKnow team tables remain a separate compatible group.
  user_id := 'f8160000-0000-0000-0000-000000000011';
  perform set_config('request.jwt.claim.sub', user_id::text, true);
  first_room := public.bf_mini_public_match('{"game":"youknow","mode":"teams","capacity":4,"coin_multiplier":1}'::jsonb);
  user_id := 'f8160000-0000-0000-0000-000000000012';
  perform set_config('request.jwt.claim.sub', user_id::text, true);
  second_room := public.bf_mini_public_match('{"game":"youknow","mode":"teams","capacity":4,"coin_multiplier":1}'::jsonb);
  assert second_room = first_room;
  assert (select mode = 'teams' and capacity = 4 and kind = 'public'
    from public.bf_mini_rooms where id = first_room);
  delete from public.bf_mini_rooms where id = first_room;

  -- With both teammates returning before anyone else, the normal team-choice
  -- function seats the partner with the host and leaves both unready.
  user_id := 'f8160000-0000-0000-0000-000000000011';
  perform set_config('request.jwt.claim.sub', user_id::text, true);
  first_room := public.bf_mini_public_match(jsonb_build_object(
    'game','youknow','mode','teams','capacity',4,'coin_multiplier',1,
    'rematch_teammate_id','f8160000-0000-0000-0000-000000000012'
  ));
  user_id := 'f8160000-0000-0000-0000-000000000012';
  perform set_config('request.jwt.claim.sub', user_id::text, true);
  second_room := public.bf_mini_public_match(jsonb_build_object(
    'game','youknow','mode','teams','capacity',4,'coin_multiplier',1,
    'rematch_teammate_id','f8160000-0000-0000-0000-000000000011'
  ));
  assert second_room=first_room;
  assert (select host.seat%2=guest.seat%2
    from public.bf_mini_seats host
    join public.bf_mini_seats guest on guest.room_id=host.room_id
    where host.room_id=first_room and host.user_id='f8160000-0000-0000-0000-000000000011'
      and guest.user_id='f8160000-0000-0000-0000-000000000012');
  assert not exists(select 1 from public.bf_mini_seats seat_row
    where seat_row.room_id=first_room and seat_row.ready);
  delete from public.bf_mini_rooms where id=first_room;

  -- A teammate rematch is prioritized, remains public, and is still joinable
  -- by unrelated players if the expected teammate has not arrived yet.
  user_id := 'f8160000-0000-0000-0000-000000000017';
  rematch_partner := 'f8160000-0000-0000-0000-000000000018';
  perform set_config('request.jwt.claim.sub', user_id::text, true);
  first_room := public.bf_mini_public_match(jsonb_build_object(
    'game','youknow','mode','teams','capacity',4,'coin_multiplier',1,
    'rematch_teammate_id',rematch_partner
  ));
  assert (select kind='public' and rematch_partner_id=rematch_partner
    from public.bf_mini_rooms where id=first_room);

  user_id := 'f8160000-0000-0000-0000-000000000019';
  perform set_config('request.jwt.claim.sub', user_id::text, true);
  rematch_room := public.bf_mini_public_match('{"game":"youknow","mode":"teams","capacity":4,"coin_multiplier":1}'::jsonb);
  assert rematch_room=first_room, 'An unrelated public player could not join the open teammate rematch';
  assert (select kind='public' and status='waiting' from public.bf_mini_rooms where id=first_room);
  assert (select count(*)=2 from public.bf_mini_seats where room_id=first_room);
  assert not exists(select 1 from public.bf_mini_seats seat_row
    where seat_row.room_id=first_room and seat_row.user_id=rematch_partner);
  assert not exists(select 1 from public.bf_mini_seats where room_id=first_room and ready);

  -- The returning partner is still placed on the host's team after a public
  -- player has joined first and occupied the opposing seat.
  user_id := rematch_partner;
  perform set_config('request.jwt.claim.sub', user_id::text, true);
  second_room := public.bf_mini_public_match(jsonb_build_object(
    'game','youknow','mode','teams','capacity',4,'coin_multiplier',1,
    'rematch_teammate_id','f8160000-0000-0000-0000-000000000017'
  ));
  assert second_room=first_room, 'Returning teammates did not join the same public room';
  assert (select host.seat%2=guest.seat%2
    from public.bf_mini_seats host
    join public.bf_mini_seats guest on guest.room_id=host.room_id
    where host.room_id=first_room and host.user_id='f8160000-0000-0000-0000-000000000017'
      and guest.user_id=rematch_partner);
  assert (select seat_row.seat=1 from public.bf_mini_seats seat_row
    where seat_row.room_id=first_room and seat_row.user_id='f8160000-0000-0000-0000-000000000019');
  assert not exists(select 1 from public.bf_mini_seats seat_row
    where seat_row.room_id=first_room and seat_row.user_id in
      ('f8160000-0000-0000-0000-000000000017','f8160000-0000-0000-0000-000000000018')
      and seat_row.ready);
  assert (select kind='public' and status='waiting' from public.bf_mini_rooms where id=first_room);
  assert (select count(*)=3 from public.bf_mini_seats where room_id=first_room);
  assert not exists(select 1 from public.bf_mini_seats where room_id=first_room and ready);

  -- A full public room is not oversubscribed; a new search opens another public room.
  user_id := 'f8160000-0000-0000-0000-000000000013';
  perform set_config('request.jwt.claim.sub', user_id::text, true);
  test_room_id := public.bf_mini_public_match('{"game":"chess","mode":"solo","capacity":2}'::jsonb);
  assert test_room_id <> first_chess_room, 'A full public room must not be oversubscribed';
  assert (select kind = 'public' from public.bf_mini_rooms where id = test_room_id);
  delete from public.bf_mini_rooms where id = test_room_id;

  -- A private room never becomes a match target or changes kind.
  user_id := 'f8160000-0000-0000-0000-000000000014';
  perform set_config('request.jwt.claim.sub', user_id::text, true);
  private_room := public.bf_mini_lobby('create', '{"game":"chess","mode":"solo","capacity":2}'::jsonb);
  begin
    perform public.bf_mini_public_match('{"game":"chess","mode":"solo","capacity":2}'::jsonb);
    raise exception 'Expected an account with a private table to be rejected';
  exception when others then
    if sqlerrm = 'Expected an account with a private table to be rejected'
      or sqlerrm not like '%Leave or finish your current minigame first%' then
      raise;
    end if;
  end;
  assert (select kind = 'private' from public.bf_mini_rooms where id = private_room);

  -- Leaving a waiting public room removes only the current player's seat and
  -- keeps the remaining player and public table intact.
  user_id := 'f8160000-0000-0000-0000-000000000015';
  perform set_config('request.jwt.claim.sub', user_id::text, true);
  test_room_id := public.bf_mini_public_match('{"game":"chess","mode":"solo","capacity":2}'::jsonb);
  user_id := 'f8160000-0000-0000-0000-000000000016';
  perform set_config('request.jwt.claim.sub', user_id::text, true);
  assert public.bf_mini_public_match('{"game":"chess","mode":"solo","capacity":2}'::jsonb) = test_room_id;
  user_id := 'f8160000-0000-0000-0000-000000000015';
  perform set_config('request.jwt.claim.sub', user_id::text, true);
  perform public.bf_mini_lobby('leave', jsonb_build_object('room_id', test_room_id));
  assert (select r.status = 'waiting' and r.host_id = 'f8160000-0000-0000-0000-000000000016'
    from public.bf_mini_rooms r where r.id = test_room_id);
  assert exists(select 1 from public.bf_mini_seats s
    where s.room_id = test_room_id and s.user_id = 'f8160000-0000-0000-0000-000000000016');
  assert not exists(select 1 from public.bf_mini_seats s
    where s.room_id = test_room_id and s.user_id = 'f8160000-0000-0000-0000-000000000015');
  user_id := 'f8160000-0000-0000-0000-000000000016';
  perform set_config('request.jwt.claim.sub', user_id::text, true);
  perform public.bf_mini_lobby('leave', jsonb_build_object('room_id', test_room_id));
  assert (select r.status = 'closed' from public.bf_mini_rooms r where r.id = test_room_id);
  assert not exists(select 1 from public.bf_mini_seats s where s.room_id = test_room_id);

  -- Leaving an active game after returning to its room forfeits only that seat.
  user_id := 'f8160000-0000-0000-0000-000000000015';
  perform set_config('request.jwt.claim.sub', user_id::text, true);
  test_room_id := public.bf_mini_public_match('{"game":"chess","mode":"solo","capacity":2}'::jsonb);
  user_id := 'f8160000-0000-0000-0000-000000000016';
  perform set_config('request.jwt.claim.sub', user_id::text, true);
  assert public.bf_mini_public_match('{"game":"chess","mode":"solo","capacity":2}'::jsonb) = test_room_id;
  update public.bf_mini_rooms set status = 'active' where id = test_room_id;
  user_id := 'f8160000-0000-0000-0000-000000000016';
  perform set_config('request.jwt.claim.sub', user_id::text, true);
  perform public.bf_mini_lobby('leave', jsonb_build_object('room_id', test_room_id));
  assert (select s.forfeited and s.control_bot from public.bf_mini_seats s
    where s.room_id = test_room_id and s.user_id = 'f8160000-0000-0000-0000-000000000016');
  assert (select not s.forfeited and not s.control_bot from public.bf_mini_seats s
    where s.room_id = test_room_id and s.user_id = 'f8160000-0000-0000-0000-000000000015');
  assert (select r.status = 'active' from public.bf_mini_rooms r where r.id = test_room_id);

  raise notice 'PASS: public rooms match safely, returning YouKnow teammates stay together, open rematches accept public players, leave actions are isolated, and private rooms remain private.';
end
$$;

rollback;
