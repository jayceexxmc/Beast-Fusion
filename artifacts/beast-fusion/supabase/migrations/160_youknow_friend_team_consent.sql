begin;

create table public.bf_mini_team_switch_requests (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.bf_mini_rooms(id) on delete cascade,
  requester_id uuid not null references auth.users(id) on delete cascade,
  requester_seat integer not null check (requester_seat between 0 and 3),
  displaced_id uuid not null references auth.users(id) on delete cascade,
  displaced_seat integer not null check (displaced_seat between 0 and 3),
  target_team smallint not null check (target_team in (0, 1)),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'declined', 'cancelled', 'expired')),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default clock_timestamp() + interval '2 minutes',
  resolved_at timestamptz,
  check (requester_id <> displaced_id),
  check (requester_seat <> displaced_seat)
);

create index bf_mini_team_switch_pending_room
  on public.bf_mini_team_switch_requests(room_id, expires_at)
  where status = 'pending';

alter table public.bf_mini_team_switch_requests enable row level security;
revoke all on public.bf_mini_team_switch_requests from public, anon, authenticated;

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

  update public.bf_mini_team_switch_requests
  set status = 'expired', resolved_at = clock_timestamp()
  where room_id = p_room and status = 'pending'
    and (expires_at <= clock_timestamp()
      or not exists (
        select 1 from public.bf_mini_seats s
        where s.room_id = p_room and s.user_id = requester_id and s.seat = requester_seat and not s.forfeited
      )
      or not exists (
        select 1 from public.bf_mini_seats s
        where s.room_id = p_room and s.user_id = displaced_id and s.seat = displaced_seat and not s.forfeited
      ));
  if exists (
    select 1 from public.bf_mini_team_switch_requests
    where room_id = p_room and status = 'pending' and expires_at > clock_timestamp()
  ) then
    raise exception 'Resolve the current team-switch request first';
  end if;

  select * into v_player
  from public.bf_mini_seats
  where room_id = p_room and user_id = v_uid and not is_bot and not forfeited
  for update;
  if v_player.room_id is null then raise exception 'Join this lobby before choosing a team'; end if;
  if v_player.seat % 2 = p_team then return p_room; end if;

  select slots.seat into v_target
  from generate_series(0, v_room.capacity - 1) as slots(seat)
  left join public.bf_mini_seats occupied
    on occupied.room_id = p_room and occupied.seat = slots.seat
  where slots.seat % 2 = p_team
    and (occupied.seat is null or occupied.is_bot)
  order by case when occupied.seat is null then 0 else 1 end, slots.seat
  limit 1;

  if v_target is not null then
    select * into v_target_player
    from public.bf_mini_seats
    where room_id = p_room and seat = v_target
    for update;

    if v_target_player.room_id is null then
      update public.bf_mini_seats
      set seat = v_target, ready = false
      where room_id = p_room and user_id = v_uid;
    elsif v_target_player.is_bot then
      delete from public.bf_mini_seats
      where room_id = p_room and seat = v_target and is_bot;

      update public.bf_mini_seats
      set seat = v_target, ready = false
      where room_id = p_room and user_id = v_uid;

      v_target_player.seat := v_player.seat;
      insert into public.bf_mini_seats select v_target_player.*;
    end if;
  else
    -- A human seat is not silently taken. The displaced player gets the
    -- specific request and can approve or decline the swap.
    select * into v_target_player
    from public.bf_mini_seats
    where room_id = p_room and seat % 2 = p_team
      and user_id is not null and not is_bot and not forfeited
    order by seat
    limit 1
    for update;
    if v_target_player.room_id is null then raise exception 'That team has no available seat'; end if;

    insert into public.bf_mini_team_switch_requests(
      room_id, requester_id, requester_seat, displaced_id, displaced_seat, target_team
    ) values (
      p_room, v_uid, v_player.seat, v_target_player.user_id, v_target_player.seat, p_team
    );
  end if;

  update public.bf_mini_rooms
  set version = version + 1, updated_at = clock_timestamp()
  where id = p_room;
  insert into public.bf_mini_events(room_id, version)
  select id, version from public.bf_mini_rooms where id = p_room;

  return p_room;
end;
$$;

create or replace function public.bf_mini_team_switch_action(
  p_room uuid, p_request uuid, p_action text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.bf_mini_rooms;
  v_request public.bf_mini_team_switch_requests;
  v_requester public.bf_mini_seats;
  v_displaced public.bf_mini_seats;
begin
  if v_uid is null then raise exception 'Sign in to respond to a team switch'; end if;
  if p_action not in ('approve', 'decline', 'cancel') then raise exception 'Invalid team-switch response'; end if;

  select * into v_room from public.bf_mini_rooms where id = p_room for update;
  if v_room.id is null then raise exception 'This lobby is unavailable'; end if;
  select * into v_request from public.bf_mini_team_switch_requests
  where id = p_request and room_id = p_room for update;
  if v_request.id is null then raise exception 'This team-switch request is unavailable'; end if;
  if (p_action = 'cancel' and v_uid <> v_request.requester_id)
    or (p_action <> 'cancel' and v_uid <> v_request.displaced_id) then
    raise exception 'Only the displaced player can approve or decline; only the requester can cancel';
  end if;
  if v_request.status <> 'pending' or v_request.expires_at <= clock_timestamp() then
    if v_request.id is not null and v_request.status = 'pending' then
      update public.bf_mini_team_switch_requests
      set status = 'expired', resolved_at = clock_timestamp()
      where id = v_request.id;
      update public.bf_mini_rooms set version = version + 1, updated_at = clock_timestamp() where id = p_room;
      insert into public.bf_mini_events(room_id, version)
      select id, version from public.bf_mini_rooms where id = p_room;
    end if;
    return p_room;
  end if;
  if v_room.status <> 'waiting' then raise exception 'The lobby has started; team changes are closed'; end if;

  if p_action = 'cancel' then
    update public.bf_mini_team_switch_requests
    set status = 'cancelled', resolved_at = clock_timestamp()
    where id = v_request.id;
  else
    if p_action = 'decline' then
      update public.bf_mini_team_switch_requests
      set status = 'declined', resolved_at = clock_timestamp()
      where id = v_request.id;
    else
      select * into v_requester
      from public.bf_mini_seats
      where room_id = p_room and user_id = v_request.requester_id
        and seat = v_request.requester_seat and not is_bot and not forfeited
      for update;
      select * into v_displaced
      from public.bf_mini_seats
      where room_id = p_room and user_id = v_request.displaced_id
        and seat = v_request.displaced_seat and not is_bot and not forfeited
      for update;
      if v_requester.room_id is null or v_displaced.room_id is null
        or v_requester.seat % 2 = v_request.target_team then
        update public.bf_mini_team_switch_requests
        set status = 'expired', resolved_at = clock_timestamp()
        where id = v_request.id;
      else
        delete from public.bf_mini_seats
        where room_id = p_room and seat in (v_request.requester_seat, v_request.displaced_seat);
        v_requester.seat := v_request.displaced_seat;
        v_requester.ready := false;
        v_displaced.seat := v_request.requester_seat;
        v_displaced.ready := false;
        insert into public.bf_mini_seats select v_requester.*;
        insert into public.bf_mini_seats select v_displaced.*;
        update public.bf_mini_team_switch_requests
        set status = 'approved', resolved_at = clock_timestamp()
        where id = v_request.id;
      end if;
    end if;
  end if;

  update public.bf_mini_rooms
  set version = version + 1, updated_at = clock_timestamp()
  where id = p_room;
  insert into public.bf_mini_events(room_id, version)
  select id, version from public.bf_mini_rooms where id = p_room;
  return p_room;
end;
$$;

revoke all on function public.bf_mini_choose_team(uuid, integer),
  public.bf_mini_team_switch_action(uuid, uuid, text) from public, anon;
grant execute on function public.bf_mini_choose_team(uuid, integer),
  public.bf_mini_team_switch_action(uuid, uuid, text) to authenticated, service_role;

-- Preserve current room actions and stake checks, adding a pre-start guard and
-- seating a friend on the inviter's team when that team has an open/bot seat.
do $$
declare
  definition text;
  anchor text;
  replacement text;
begin
  definition := pg_get_functiondef('public.bf_mini_lobby(text,jsonb)'::regprocedure);

  anchor := 'previous_multiplier integer;';
  if position(anchor in definition) = 0 then raise exception 'Unexpected minigame lobby variable declarations'; end if;
  definition := replace(definition, anchor, anchor || ' inviter uuid; preferred_team integer; target_seat integer;');

  anchor := 'if uid is null then raise exception ''Sign in required'';end if;';
  if position(anchor in definition) = 0 then raise exception 'Unexpected minigame lobby authentication guard'; end if;
  replacement := anchor || chr(10) ||
    ' if p_action=''start'' then' || chr(10) ||
    '  select * into r from public.bf_mini_rooms where id=(p_payload->>''room_id'')::uuid for update;' || chr(10) ||
    '  if r.id is not null and r.host_id=uid then' || chr(10) ||
    '   update public.bf_mini_team_switch_requests set status=''expired'',resolved_at=clock_timestamp()' || chr(10) ||
    '   where room_id=r.id and status=''pending'' and expires_at<=clock_timestamp();' || chr(10) ||
    '   update public.bf_mini_team_switch_requests q set status=''expired'',resolved_at=clock_timestamp()' || chr(10) ||
    '   where q.room_id=r.id and q.status=''pending'' and (' || chr(10) ||
    '    not exists(select 1 from public.bf_mini_seats seatrow where seatrow.room_id=q.room_id and seatrow.user_id=q.requester_id and seatrow.seat=q.requester_seat and not seatrow.forfeited)' || chr(10) ||
    '    or not exists(select 1 from public.bf_mini_seats seatrow where seatrow.room_id=q.room_id and seatrow.user_id=q.displaced_id and seatrow.seat=q.displaced_seat and not seatrow.forfeited));' || chr(10) ||
    '   if exists(select 1 from public.bf_mini_team_switch_requests where room_id=r.id and status=''pending'' and expires_at>clock_timestamp()) then' || chr(10) ||
    '    raise exception ''Resolve the pending team-switch request before starting'';' || chr(10) ||
    '   end if;' || chr(10) ||
    '  end if;' || chr(10) ||
    ' end if;';
  definition := replace(definition, anchor, replacement);

  anchor := 'rid:=public.bf_mini_lobby_before_stakes(p_action,p_payload);';
  if position(anchor in definition) = 0 then raise exception 'Unexpected minigame lobby delegation'; end if;
  replacement := anchor || chr(10) ||
    '  if p_action=''join'' and exists(select 1 from public.bf_mini_rooms where id=rid and game=''youknow'' and mode=''teams'' and capacity=4) then' || chr(10) ||
    '   select m.sender_id into inviter from public.bf_inbox_messages m' || chr(10) ||
    '   where m.target_id=uid and m.request_payload->>''friend_room_invite''=''true'' and m.request_payload->>''room_type''=''minigame'' and m.request_payload->>''room_id''=rid::text and m.sender_id<>uid' || chr(10) ||
    '   order by m.sent_at desc limit 1;' || chr(10) ||
    '   if inviter is not null then' || chr(10) ||
    '    select seat%2 into preferred_team from public.bf_mini_seats where room_id=rid and user_id=inviter and not is_bot and not forfeited;' || chr(10) ||
    '    if preferred_team is not null then' || chr(10) ||
    '     select slots.seat into target_seat from generate_series(0,3) slots(seat)' || chr(10) ||
    '     left join public.bf_mini_seats occupied on occupied.room_id=rid and occupied.seat=slots.seat' || chr(10) ||
    '     where slots.seat%2=preferred_team and (occupied.seat is null or occupied.is_bot)' || chr(10) ||
    '     order by case when occupied.seat is null then 0 else 1 end,slots.seat limit 1;' || chr(10) ||
    '     if target_seat is not null then' || chr(10) ||
    '      delete from public.bf_mini_seats where room_id=rid and seat=target_seat and is_bot;' || chr(10) ||
    '      update public.bf_mini_seats set seat=target_seat where room_id=rid and user_id=uid;' || chr(10) ||
    '      update public.bf_mini_rooms set version=version+1,updated_at=clock_timestamp() where id=rid;' || chr(10) ||
    '      insert into public.bf_mini_events(room_id,version) select id,version from public.bf_mini_rooms where id=rid;' || chr(10) ||
    '     end if;' || chr(10) ||
    '    end if;' || chr(10) ||
    '   end if;' || chr(10) ||
    '  end if;';
  definition := replace(definition, anchor, replacement);

  execute definition;
end;
$$;

-- Quick Match also starts through its worker, so make it honor the same
-- consent request and serialize against the locked room row.
do $$
declare
  definition text;
  anchor text;
  replacement text;
begin
  definition := pg_get_functiondef('public.bf_mini_quick_start(uuid,boolean)'::regprocedure);
  anchor := 'if r.status<>''waiting'' or r.kind<>''quick'' or r.host_id is distinct from old_host then return false;end if;';
  if position(anchor in definition) = 0 then raise exception 'Unexpected Quick Match start guard'; end if;
  replacement := anchor || chr(10) ||
    ' update public.bf_mini_team_switch_requests q set status=''expired'',resolved_at=clock_timestamp()' || chr(10) ||
    ' where q.room_id=r.id and q.status=''pending'' and (q.expires_at<=clock_timestamp()' || chr(10) ||
    '  or not exists(select 1 from public.bf_mini_seats seatrow where seatrow.room_id=r.id and seatrow.user_id=q.requester_id and seatrow.seat=q.requester_seat and not seatrow.forfeited)' || chr(10) ||
    '  or not exists(select 1 from public.bf_mini_seats seatrow where seatrow.room_id=r.id and seatrow.user_id=q.displaced_id and seatrow.seat=q.displaced_seat and not seatrow.forfeited));' || chr(10) ||
    ' if exists(select 1 from public.bf_mini_team_switch_requests where room_id=r.id and status=''pending'' and expires_at>clock_timestamp()) then return false;end if;';
  definition := replace(definition, anchor, replacement);
  execute definition;
end;
$$;

-- Expose the request summary to lobby members so the host sees why the table
-- cannot start; only the requester and displaced player receive action buttons.
do $$
declare
  definition text;
  anchor text;
  replacement text;
begin
  definition := pg_get_functiondef('public.bf_mini_load(uuid,uuid,uuid)'::regprocedure);
  anchor := ' return jsonb_build_object(''room'',to_jsonb(r),''seats'',seats,';
  if position(anchor in definition) = 0 then raise exception 'Unexpected minigame loader response'; end if;
  replacement :=
    ' update public.bf_mini_team_switch_requests q set status=''expired'',resolved_at=clock_timestamp()' || chr(10) ||
    ' where q.room_id=p_room and q.status=''pending'' and (q.expires_at<=clock_timestamp()' || chr(10) ||
    '  or not exists(select 1 from public.bf_mini_seats seatrow where seatrow.room_id=p_room and seatrow.user_id=q.requester_id and seatrow.seat=q.requester_seat and not seatrow.forfeited)' || chr(10) ||
    '  or not exists(select 1 from public.bf_mini_seats seatrow where seatrow.room_id=p_room and seatrow.user_id=q.displaced_id and seatrow.seat=q.displaced_seat and not seatrow.forfeited));' || chr(10) ||
    ' return jsonb_build_object(''room'',to_jsonb(r),''team_switch_request'',' || chr(10) ||
    '  (select jsonb_build_object(''id'',q.id,''requester_id'',q.requester_id,''requester_name'',requester.username,' ||
    '''displaced_id'',q.displaced_id,''displaced_name'',displaced.username,''target_team'',q.target_team,''expires_at'',q.expires_at)' || chr(10) ||
    '   from public.bf_mini_team_switch_requests q' || chr(10) ||
    '   join public.bf_mini_seats requester on requester.room_id=q.room_id and requester.user_id=q.requester_id and requester.seat=q.requester_seat' || chr(10) ||
    '   join public.bf_mini_seats displaced on displaced.room_id=q.room_id and displaced.user_id=q.displaced_id and displaced.seat=q.displaced_seat' || chr(10) ||
    '   where q.room_id=p_room and q.status=''pending'' and q.expires_at>clock_timestamp() and p_uid is not null limit 1),''seats'',seats,';
  definition := replace(definition, anchor, replacement);
  execute definition;
end;
$$;

notify pgrst, 'reload schema';
commit;
