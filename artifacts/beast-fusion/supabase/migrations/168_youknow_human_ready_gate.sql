begin;

-- The normal lobby UI already has a Ready action, but the legacy YouKnow
-- Quick Match path marked players ready as soon as they joined its queue.
-- Keep the authoritative start check explicit for every room kind.
do $patch$
declare
 definition text;
 needle text;
 replacement text;
begin
 definition:=pg_get_functiondef('public.bf_mini_lobby_core(text,jsonb)'::regprocedure);
 needle:=$needle$if r.host_id<>uid then raise exception 'Only the host can start'; end if;$needle$;
 if position(needle in definition)=0 then
  raise exception 'Unexpected minigame core start authorization';
 end if;
 replacement:=needle||chr(10)||$body$
        if r.game='youknow' and exists(
          select 1 from public.bf_mini_seats
          where room_id=rid and not is_bot and not forfeited and not ready
        ) then
          raise exception 'Every human player must ready up before YouKnow can start';
        end if;
$body$;
 definition:=replace(definition,needle,replacement);
 execute definition;

 definition:=pg_get_functiondef('public.bf_mini_lobby(text,jsonb)'::regprocedure);
 needle:=' if uid is null then raise exception ''Sign in required'';end if;';
 if position(needle in definition)=0 then
  raise exception 'Unexpected minigame lobby authentication guard';
 end if;
 replacement:=needle||chr(10)||
  ' if p_action=''quick_match'' and p_payload->>''game''=''youknow'' then raise exception ''Quick Match is no longer available for YouKnow. Create or join a public or private room.''; end if;'||chr(10)||
  ' if p_action=''join_public'' and exists(select 1 from public.bf_mini_rooms where id=(p_payload->>''room_id'')::uuid and game=''youknow'' and kind=''quick'') then raise exception ''YouKnow quick-match rooms are no longer available'';end if;';
 definition:=replace(definition,needle,replacement);
 execute definition;

 -- Retire any queued YouKnow seats that were marked ready automatically.
 -- They remain leaveable but cannot be started or rediscovered as public rooms.
 with reset_seats as (
  update public.bf_mini_seats s set ready=false
  from public.bf_mini_rooms r
  where s.room_id=r.id and r.game='youknow' and r.kind='quick' and r.status='waiting'
   and not s.is_bot and not s.forfeited and s.ready
  returning s.room_id
 ), changed_rooms as (
  update public.bf_mini_rooms r set version=r.version+1,updated_at=clock_timestamp()
  where r.id in(select distinct room_id from reset_seats)
  returning r.id,r.version
 )
 insert into public.bf_mini_events(room_id,version)
 select id,version from changed_rooms;

 -- Keep abandoned, unready legacy searches out of the worker queue.
 definition:=pg_get_functiondef('public.bf_mini_pending()'::regprocedure);
 needle:=$needle$or (r.status='waiting' and r.kind='quick' and r.expires_at>clock_timestamp() and
    (r.fill_at<=clock_timestamp() or (select count(*) from public.bf_mini_seats s where s.room_id=r.id)>=r.capacity))$needle$;
 if position(needle in definition)=0 then
  raise exception 'Unexpected minigame pending-room query';
 end if;
 replacement:=$replacement$or (r.status='waiting' and r.kind='quick' and r.expires_at>clock_timestamp() and
    (r.fill_at<=clock_timestamp() or (select count(*) from public.bf_mini_seats s where s.room_id=r.id)>=r.capacity)
    and not (r.game='youknow' and exists(
      select 1 from public.bf_mini_seats ready_seat
      where ready_seat.room_id=r.id and not ready_seat.is_bot and not ready_seat.forfeited and not ready_seat.ready
    )))$replacement$;
 definition:=replace(definition,needle,replacement);
 execute definition;

 -- Hide unsupported legacy YouKnow Quick Match rooms from the public picker.
 definition:=pg_get_functiondef('public.bf_public_lobbies(text)'::regprocedure);
 needle:='from jsonb_array_elements(public.bf_public_lobbies_before_ranked(p_game))x';
 if position(needle in definition)=0 then
  raise exception 'Unexpected public lobby response wrapper';
 end if;
 replacement:=needle||' where not (x->>''game''=''youknow'' and x->>''kind''=''quick'')';
 definition:=replace(definition,needle,replacement);
 execute definition;
end
$patch$;

notify pgrst,'reload schema';
commit;
