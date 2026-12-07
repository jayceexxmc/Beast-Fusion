create or replace function public.bf_mini_choose_team(p_room uuid, p_team integer)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.bf_mini_rooms;
  v_player public.bf_mini_seats;
  v_bot public.bf_mini_seats;
  v_target integer;
begin
  if v_uid is null then raise exception 'Sign in to choose a team'; end if;
  if p_team not in (0, 1) then raise exception 'Choose Team 1 or Team 2'; end if;

  select * into v_room
  from public.bf_mini_rooms
  where id = p_room
  for update;

  if v_room.id is null or v_room.status <> 'waiting' or v_room.expires_at <= clock_timestamp() then
    raise exception 'This lobby is no longer accepting team changes';
  end if;
  if v_room.kind <> 'public' or v_room.game <> 'youknow' or v_room.mode <> 'teams' or v_room.capacity <> 4 then
    raise exception 'Team selection is only available in public 2v2 YouKnow rooms';
  end if;

  select * into v_player
  from public.bf_mini_seats
  where room_id = p_room and user_id = v_uid and not is_bot and not forfeited
  for update;
  if v_player.room_id is null then raise exception 'Join this lobby before choosing a team'; end if;
  if v_player.ready then raise exception 'Choose your team before readying up'; end if;
  if v_player.seat % 2 = p_team then return p_room; end if;

  select slot into v_target
  from generate_series(0, v_room.capacity - 1) slot
  left join public.bf_mini_seats occupied
    on occupied.room_id = p_room and occupied.seat = slot
  where slot % 2 = p_team
    and (occupied.seat is null or occupied.is_bot)
  order by case when occupied.seat is null then 0 else 1 end, slot
  limit 1;

  if v_target is null then raise exception 'That team has no open seat'; end if;

  select * into v_bot
  from public.bf_mini_seats
  where room_id = p_room and seat = v_target
  for update;

  if v_bot.room_id is null then
    update public.bf_mini_seats
    set seat = v_target
    where room_id = p_room and user_id = v_uid;
  elsif v_bot.is_bot then
    delete from public.bf_mini_seats
    where room_id = p_room and seat = v_target and is_bot;

    update public.bf_mini_seats
    set seat = v_target
    where room_id = p_room and user_id = v_uid;

    insert into public.bf_mini_seats(room_id, seat, username, is_bot, ready)
    values (p_room, v_player.seat, v_bot.username, true, true);
  else
    raise exception 'That team has no open seat';
  end if;

  update public.bf_mini_rooms
  set version = version + 1, updated_at = clock_timestamp()
  where id = p_room;
  insert into public.bf_mini_events(room_id, version)
  select id, version from public.bf_mini_rooms where id = p_room;

  return p_room;
end;
$$;

revoke all on function public.bf_mini_choose_team(uuid, integer) from public, anon;
grant execute on function public.bf_mini_choose_team(uuid, integer) to authenticated, service_role;
