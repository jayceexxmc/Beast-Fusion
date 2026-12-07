begin;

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
  v_target_player public.bf_mini_seats;
  v_target integer;
begin
  if v_uid is null then raise exception 'Sign in to choose a team'; end if;
  if p_team is null or p_team not in (0, 1) then raise exception 'Choose Team 1 or Team 2'; end if;

  select * into v_room
  from public.bf_mini_rooms
  where id = p_room
  for update;

  if v_room.id is null or v_room.status <> 'waiting' or v_room.expires_at <= clock_timestamp() then
    raise exception 'This lobby is no longer accepting team changes';
  end if;
  if v_room.game <> 'youknow' or v_room.mode <> 'teams' or v_room.capacity <> 4 then
    raise exception 'Team selection is only available in 2v2 YouKnow rooms';
  end if;

  select * into v_player
  from public.bf_mini_seats
  where room_id = p_room and user_id = v_uid and not is_bot and not forfeited
  for update;
  if v_player.room_id is null then raise exception 'Join this lobby before choosing a team'; end if;
  if v_player.seat % 2 = p_team then return p_room; end if;
  if v_player.ready and v_room.kind <> 'quick' then raise exception 'Choose your team before readying up'; end if;

  select slots.seat into v_target
  from generate_series(0, v_room.capacity - 1) as slots(seat)
  left join public.bf_mini_seats occupied
    on occupied.room_id = p_room and occupied.seat = slots.seat
  where slots.seat % 2 = p_team
    and (
      occupied.seat is null
      or occupied.is_bot
      or (occupied.user_id is not null and not occupied.ready and not occupied.forfeited)
    )
  order by case when occupied.seat is null then 0 when occupied.is_bot then 1 else 2 end, slots.seat
  limit 1;

  if v_target is null then raise exception 'That team has no seat available. Wait for an open seat or an unready player.'; end if;

  select * into v_target_player
  from public.bf_mini_seats
  where room_id = p_room and seat = v_target
  for update;

  if v_target_player.room_id is null then
    update public.bf_mini_seats
    set seat = v_target
    where room_id = p_room and user_id = v_uid;
  elsif v_target_player.is_bot then
    delete from public.bf_mini_seats
    where room_id = p_room and seat = v_target and is_bot;

    update public.bf_mini_seats
    set seat = v_target
    where room_id = p_room and user_id = v_uid;

    insert into public.bf_mini_seats
      (room_id,seat,user_id,username,is_bot,control_bot,ready,bet,last_seen_at,forfeited,coin_multiplier)
    values
      (p_room,v_player.seat,v_target_player.user_id,v_target_player.username,v_target_player.is_bot,
       v_target_player.control_bot,v_target_player.ready,v_target_player.bet,v_target_player.last_seen_at,
       v_target_player.forfeited,v_target_player.coin_multiplier);
  elsif v_target_player.user_id is not null and not v_target_player.ready and not v_target_player.forfeited then
    -- Delete and reinsert both rows to avoid transient collisions on (room_id, seat).
    delete from public.bf_mini_seats
    where room_id = p_room and seat in (v_player.seat, v_target);

    insert into public.bf_mini_seats
      (room_id,seat,user_id,username,is_bot,control_bot,ready,bet,last_seen_at,forfeited,coin_multiplier)
    values
      (p_room,v_target,v_player.user_id,v_player.username,v_player.is_bot,v_player.control_bot,
       v_player.ready,v_player.bet,v_player.last_seen_at,v_player.forfeited,v_player.coin_multiplier),
      (p_room,v_player.seat,v_target_player.user_id,v_target_player.username,v_target_player.is_bot,
       v_target_player.control_bot,v_target_player.ready,v_target_player.bet,v_target_player.last_seen_at,
       v_target_player.forfeited,v_target_player.coin_multiplier);
  else
    raise exception 'That team has no seat available';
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

notify pgrst, 'reload schema';
commit;
