begin;

create or replace function public.bf_mini_offline_prepare(p_room uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  r public.bf_mini_rooms;
  existing public.bf_mini_offline_sessions;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  select * into r from public.bf_mini_rooms where id=p_room for update;
  if not found then raise exception 'Game room not found'; end if;
  if r.status<>'active' or r.game not in ('blackjack','youknow','connect_four') then
    raise exception 'Only active Blackjack, YouKnow or Connect Four games can be prepared for offline play';
  end if;
  if r.game='blackjack' and r.capacity<>1 then raise exception 'Offline Blackjack must be a solo dealer game'; end if;
  if r.game='connect_four' and (r.capacity<>2 or r.mode<>'solo') then
    raise exception 'Offline Connect Four must be a solo game against a bot';
  end if;
  if not exists (
    select 1 from public.bf_mini_seats
    where room_id=p_room and user_id=uid and not is_bot and not forfeited
  ) then raise exception 'You are not an active player in this game'; end if;
  if exists (
    select 1 from public.bf_mini_seats
    where room_id=p_room and not is_bot and not forfeited and user_id<>uid
  ) then raise exception 'Offline play is only available when you are the only human player'; end if;
  if r.state is null then raise exception 'The game is not ready for offline play'; end if;

  select * into existing from public.bf_mini_offline_sessions where room_id=p_room for update;
  if found then
    if existing.user_id<>uid then raise exception 'This game belongs to another player'; end if;
    if existing.status='completed' then raise exception 'This offline game has already been completed'; end if;
    if existing.expires_at>clock_timestamp() then
      return jsonb_build_object(
        'session_id',existing.session_id,
        'expires_at',existing.expires_at,
        'state',existing.initial_state
      );
    end if;
    delete from public.bf_mini_offline_sessions where session_id=existing.session_id;
  end if;

  insert into public.bf_mini_offline_sessions(room_id,user_id,initial_state,expires_at)
  values(p_room,uid,r.state,clock_timestamp()+interval '30 days')
  returning * into existing;
  return jsonb_build_object(
    'session_id',existing.session_id,
    'expires_at',existing.expires_at,
    'state',existing.initial_state
  );
end
$function$;

commit;
