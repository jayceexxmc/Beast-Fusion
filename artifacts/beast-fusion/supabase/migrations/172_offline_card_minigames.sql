begin;

create table if not exists public.bf_mini_offline_sessions (
  session_id uuid primary key default gen_random_uuid(),
  room_id uuid not null unique references public.bf_mini_rooms(id) on delete cascade,
  user_id uuid not null,
  initial_state jsonb not null,
  status text not null default 'active' check (status in ('active', 'completed')),
  completion_request uuid,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null
);

alter table public.bf_mini_offline_sessions enable row level security;
revoke all on table public.bf_mini_offline_sessions from public, anon, authenticated;
grant all on table public.bf_mini_offline_sessions to service_role;

create or replace function public.bf_mini_offline_prepare(p_room uuid)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid := auth.uid();
  r public.bf_mini_rooms;
  existing public.bf_mini_offline_sessions;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  select * into r from public.bf_mini_rooms where id=p_room for update;
  if not found then raise exception 'Game room not found'; end if;
  if r.status<>'active' or r.game not in ('blackjack','youknow') then
    raise exception 'Only active Blackjack or YouKnow games can be prepared for offline play';
  end if;
  if r.game='blackjack' and r.capacity<>1 then raise exception 'Offline Blackjack must be a solo dealer game'; end if;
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
$$;

create or replace function public.bf_mini_offline_claim(p_room uuid,p_session uuid,p_request uuid)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid := auth.uid();
  s public.bf_mini_offline_sessions;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  if p_request is null then raise exception 'Invalid offline completion request'; end if;
  select * into s from public.bf_mini_offline_sessions
  where room_id=p_room and session_id=p_session for update;
  if not found or s.user_id<>uid then raise exception 'Offline game session not found'; end if;
  if s.status='completed' then
    if s.completion_request<>p_request then raise exception 'This offline game has already been claimed'; end if;
    return jsonb_build_object('state',s.initial_state,'already_completed',true);
  end if;
  if s.expires_at<=clock_timestamp() then raise exception 'Offline game session expired'; end if;
  if s.completion_request is not null and s.completion_request<>p_request then
    raise exception 'A different completion is already being processed for this game';
  end if;
  update public.bf_mini_offline_sessions set completion_request=p_request
  where session_id=p_session;
  return jsonb_build_object('state',s.initial_state,'already_completed',false);
end
$$;

create or replace function public.bf_mini_offline_finish(p_room uuid,p_session uuid,p_request uuid)
returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in required'; end if;
  update public.bf_mini_offline_sessions
  set status='completed'
  where room_id=p_room and session_id=p_session and user_id=uid
    and completion_request=p_request and status='active';
  if found then return true; end if;
  return exists(
    select 1 from public.bf_mini_offline_sessions
    where room_id=p_room and session_id=p_session and user_id=uid
      and completion_request=p_request and status='completed'
  );
end
$$;

create or replace function public.bf_mini_offline_is_locked(p_room uuid)
returns boolean
language sql security definer set search_path=public,pg_temp as $$
  select exists(
    select 1 from public.bf_mini_offline_sessions
    where room_id=p_room and status='active' and expires_at>clock_timestamp()
  )
$$;

revoke all on function public.bf_mini_offline_prepare(uuid),
  public.bf_mini_offline_claim(uuid,uuid,uuid),
  public.bf_mini_offline_finish(uuid,uuid,uuid),
  public.bf_mini_offline_is_locked(uuid)
from public,anon,authenticated;
grant execute on function public.bf_mini_offline_prepare(uuid),
  public.bf_mini_offline_claim(uuid,uuid,uuid),
  public.bf_mini_offline_finish(uuid,uuid,uuid)
to authenticated,service_role;
grant execute on function public.bf_mini_offline_is_locked(uuid) to service_role;

-- Keep the worker from advancing a solo card game while its device has the
-- one-time offline snapshot. Preserve the existing quick-lobby readiness gate.
do $patch$
declare
  definition text;
  needle text;
  replacement text;
begin
  definition:=pg_get_functiondef('public.bf_mini_pending()'::regprocedure);
  needle:=$needle$where r.status in('preparing','active')$needle$;
  if position(needle in definition)=0 then
    raise exception 'Unexpected minigame pending-room status filter';
  end if;
  replacement:=$replacement$where not exists(
    select 1 from public.bf_mini_offline_sessions offline
    where offline.room_id=r.id and offline.status='active'
      and offline.expires_at>clock_timestamp()
  ) and (r.status in('preparing','active')$replacement$;
  definition:=replace(definition,needle,replacement);

  needle:='order by r.updated_at limit 50) q';
  if position(needle in definition)=0 or position(') '||needle in definition)>0 then
    raise exception 'Unexpected minigame pending-room query ending';
  end if;
  definition:=replace(definition,needle,') '||needle);
  execute definition;
end
$patch$;

notify pgrst,'reload schema';
commit;
