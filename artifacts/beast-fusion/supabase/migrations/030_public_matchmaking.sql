begin;
alter table public.bf_rooms drop constraint bf_rooms_kind_check;
alter table public.bf_rooms add constraint bf_rooms_kind_check check(kind in('private','quick','public'));
alter table public.bf_mini_rooms add column kind text not null default 'private' check(kind in('private','public','quick'));
alter table public.bf_mini_rooms add column fill_at timestamptz;
create index bf_mini_public_waiting on public.bf_mini_rooms(game,mode,capacity,created_at) where status='waiting' and kind in('quick','public');
-- Preserve the latest recovery, reward, deck and action guards in the current engines.
do $$declare b text;begin
 b:=pg_get_functiondef('public.bf_online_action(text,jsonb)'::regprocedure);
 if position('x.kind=''private'' and (' in b)=0 then raise exception 'Unexpected online join implementation';end if;
 b:=replace(b,'FUNCTION public.bf_online_action(','FUNCTION public.bf_online_action_core(');
 b:=replace(b,'x.kind=''private'' and (','x.kind in(''private'',''public'',''quick'') and (');
 execute b;
 b:=pg_get_functiondef('public.bf_mini_lobby(text,jsonb)'::regprocedure);
 execute replace(b,'FUNCTION public.bf_mini_lobby(','FUNCTION public.bf_mini_lobby_core(');
end $$;

create or replace function public.bf_online_action(p_action text,p_payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_rooms; result jsonb;
begin
 if auth.uid() is null then raise exception 'Sign in to play';end if;
 if p_action='create_public_room' then
  result:=public.bf_online_action_core('create_room',p_payload);
  update public.bf_rooms set kind='public',version=version+1 where id=(result->'room'->>'id')::uuid;
  return public.bf_online_state((result->'room'->>'id')::uuid);
 elsif p_action='join_public' then
  select * into r from public.bf_rooms where id=(p_payload->>'room_id')::uuid
   and kind in('quick','public') and status='waiting' and expires_at>clock_timestamp();
  if r.id is null then raise exception 'This public room is no longer available';end if;
  return public.bf_online_action_core('join',jsonb_build_object('code',r.code,'deck_id',p_payload->>'deck_id'));
 end if;
 return public.bf_online_action_core(p_action,p_payload);
end $$;

-- Metadata only: no codes, invitations, card choices, decks, wagers or game state.
create function public.bf_public_lobbies(p_game text default null) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null then raise exception 'Sign in to browse rooms';end if;
 if p_game is not null and p_game not in('arena','youknow','blackjack') then raise exception 'Invalid game';end if;
 return coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at) from (
  select r.id,'arena'::text game,r.kind,r.mode,public.bf_capacity(r.mode) capacity,p.username host_name,
   (select count(*)::int from public.bf_seats s where s.room_id=r.id and not s.is_bot) players,
   (select count(*)::int from public.bf_seats s where s.room_id=r.id and s.is_bot) bots,
   public.bf_capacity(r.mode)-(select count(*)::int from public.bf_seats s where s.room_id=r.id) open_seats,
   r.difficulty,r.created_at,case when r.auto_fill then r.fill_at else null end fill_at
  from public.bf_rooms r join public.profiles p on p.id=r.host_id
  where r.kind in('public','quick') and r.status='waiting' and r.expires_at>clock_timestamp()
   and (not r.auto_fill or r.fill_at>clock_timestamp())
   and (p_game is null or p_game='arena')
   and (select count(*) from public.bf_seats s where s.room_id=r.id)<public.bf_capacity(r.mode)
  union all
  select r.id,r.game,r.kind,r.mode,r.capacity,p.username,
   (select count(*)::int from public.bf_mini_seats s where s.room_id=r.id and not s.is_bot),
   (select count(*)::int from public.bf_mini_seats s where s.room_id=r.id and s.is_bot),
   r.capacity-(select count(*)::int from public.bf_mini_seats s where s.room_id=r.id),
   null::text,r.created_at,r.fill_at
  from public.bf_mini_rooms r join public.profiles p on p.id=r.host_id
  where r.kind in('public','quick') and r.game in('youknow','blackjack') and r.status='waiting'
   and r.expires_at>clock_timestamp() and (r.fill_at is null or r.fill_at>clock_timestamp())
   and (p_game is null or p_game=r.game)
   and (select count(*) from public.bf_mini_seats s where s.room_id=r.id)<r.capacity
  order by created_at limit 60
 )l),'[]');
end $$;

-- Server-only helper. Lock order remains account -> room, like the existing lobby.
create function public.bf_mini_quick_start(p_room uuid,p_force boolean default false) returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_mini_rooms; old_sub text:=current_setting('request.jwt.claim.sub',true); old_host uuid; n int; removed_host boolean;
begin
 select * into r from public.bf_mini_rooms where id=p_room;
 if r.id is null or r.kind<>'quick' or r.status<>'waiting' or r.host_id is null or r.expires_at<=clock_timestamp() then return false;end if;
 old_host:=r.host_id;
 perform pg_advisory_xact_lock(hashtextextended(old_host::text,120));
 select * into r from public.bf_mini_rooms where id=p_room for update;
 if r.status<>'waiting' or r.kind<>'quick' or r.host_id is distinct from old_host then return false;end if;
 select count(*) into n from public.bf_mini_seats where room_id=r.id;
 if not p_force and r.fill_at>clock_timestamp() and n<r.capacity then return false;end if;
 if p_force then update public.bf_mini_rooms set fill_at=clock_timestamp() where id=r.id;end if;
 -- A wager is still charged only at start. If funds changed while searching,
 -- release that seat without a charge; do not stall other queued players.
 if r.game='blackjack' then
  removed_host:=exists(select 1 from public.bf_mini_seats s where s.room_id=r.id and s.user_id=r.host_id
   and not exists(select 1 from public.bf_wallets w where w.user_id=s.user_id and w.balance>=s.bet));
  delete from public.bf_mini_seats s where s.room_id=r.id and not s.is_bot and
   not exists(select 1 from public.bf_wallets w where w.user_id=s.user_id and w.balance>=s.bet);
  if removed_host then
   update public.bf_mini_rooms set host_id=(select user_id from public.bf_mini_seats where room_id=r.id and not is_bot order by seat limit 1),
    status=case when exists(select 1 from public.bf_mini_seats where room_id=r.id and not is_bot) then 'waiting' else 'closed' end,
    version=version+1 where id=r.id;
   insert into public.bf_mini_events(room_id,version) select id,version from public.bf_mini_rooms where id=r.id;
   return false;
  end if;
 end if;
 if exists(select 1 from public.bf_mini_seats where room_id=r.id and not ready) then return false;end if;
 begin
  perform set_config('request.jwt.claim.sub',r.host_id::text,true);
  perform public.bf_mini_lobby_core('fill_bots',jsonb_build_object('room_id',r.id));
  perform public.bf_mini_lobby_core('start',jsonb_build_object('room_id',r.id));
 exception when others then perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);raise;end;
 perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
 return true;
end $$;

create or replace function public.bf_mini_lobby(p_action text,p_payload jsonb) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();r public.bf_mini_rooms;rid uuid;g text;m text;cap int;bet int;wait_secs int;
begin
 if uid is null then raise exception 'Sign in to play';end if;
 if p_action='quick_match' then
  g:=p_payload->>'game';m:=coalesce(p_payload->>'mode','solo');cap:=coalesce((p_payload->>'capacity')::int,2);
  bet:=coalesce((p_payload->>'bet')::int,10);wait_secs:=coalesce((p_payload->>'wait_seconds')::int,60);
  if g is null or g not in('youknow','blackjack') or m not in('solo','teams') or cap not in(2,4)
   or (m='teams' and (g<>'youknow' or cap<>4)) or (g='blackjack' and m<>'solo')
   or bet not between 1 and 100 or wait_secs not between 15 and 180 then raise exception 'Invalid matchmaking options';end if;
  perform pg_advisory_xact_lock(hashtextextended('bf-mini-queue:'||g||':'||m||':'||cap,0));
  perform pg_advisory_xact_lock(hashtextextended(uid::text,120));
  select x.* into r from public.bf_mini_rooms x join public.bf_mini_seats s on s.room_id=x.id
   where s.user_id=uid and not s.forfeited and x.status in('waiting','preparing','active') and x.expires_at>clock_timestamp() order by x.created_at desc limit 1;
  if r.id is not null then
   if r.kind='quick' and r.game=g and r.mode=m and r.capacity=cap then return r.id;end if;
   raise exception 'Leave or finish your current minigame first';
  end if;
  if g='blackjack' and not exists(select 1 from public.bf_wallets where user_id=uid and balance>=bet) then raise exception 'Not enough coins for this wager';end if;
  select * into r from public.bf_mini_rooms x where x.kind='quick' and x.game=g and x.mode=m and x.capacity=cap
   and x.status='waiting' and x.fill_at>clock_timestamp() and x.expires_at>clock_timestamp()
   and (select count(*) from public.bf_mini_seats s where s.room_id=x.id)<cap order by x.created_at limit 1 for update;
  if r.id is null then
   rid:=public.bf_mini_lobby_core('create',p_payload);
   update public.bf_mini_rooms set kind='quick',fill_at=clock_timestamp()+make_interval(secs=>wait_secs) where id=rid;
  else rid:=public.bf_mini_lobby_core('join',jsonb_build_object('code',r.code));end if;
  perform public.bf_mini_lobby_core('ready',jsonb_build_object('room_id',rid,'bet',bet));
  return rid; -- Authoritative worker starts when full or the deadline expires.
 elsif p_action='create_public' then
  rid:=public.bf_mini_lobby_core('create',p_payload);
  update public.bf_mini_rooms set kind='public' where id=rid;
  return rid;
 elsif p_action='join_public' then
  select * into r from public.bf_mini_rooms where id=(p_payload->>'room_id')::uuid and kind in('public','quick')
   and status='waiting' and expires_at>clock_timestamp() and (fill_at is null or fill_at>clock_timestamp());
  if r.id is null then raise exception 'This public table is no longer available';end if;
  if r.kind='quick' then
   -- Quick-table joining uses the same ready/wager consent as queue entry.
   bet:=coalesce((p_payload->>'bet')::int,10);
   if bet not between 1 and 100 or (r.game='blackjack' and not exists(select 1 from public.bf_wallets where user_id=uid and balance>=bet)) then raise exception 'Invalid or unaffordable wager';end if;
  end if;
  rid:=public.bf_mini_lobby_core('join',jsonb_build_object('code',r.code));
  if r.kind='quick' then perform public.bf_mini_lobby_core('ready',jsonb_build_object('room_id',rid,'bet',bet));end if;
  return rid;
 elsif p_action='start_with_bots' then
  rid:=(p_payload->>'room_id')::uuid;
  if not exists(select 1 from public.bf_mini_rooms rr join public.bf_mini_seats s on s.room_id=rr.id
   where rr.id=rid and rr.kind='quick' and rr.status='waiting' and s.user_id=uid and not s.forfeited) then raise exception 'Join a searching table first';end if;
  perform public.bf_mini_quick_start(rid,true);return rid;
 elsif p_action='join' and exists(
  select 1 from public.bf_mini_rooms x where x.kind='quick' and
   (x.code=upper(trim(p_payload->>'code')) or x.invite_token=p_payload->>'token')
 ) then
  -- Code/token joins do not carry wager consent or automatic readiness.
  -- Keep them for public/private hosted rooms, not auto-starting queues.
  raise exception 'Use Quick Match or Open rooms to join a searching table and confirm your wager';
 end if;
 return public.bf_mini_lobby_core(p_action,p_payload);
end $$;

create or replace function public.bf_mini_pending() returns jsonb
language sql security definer set search_path=public,pg_temp as $$
 select coalesce(jsonb_agg(id),'[]') from (
  select r.id from public.bf_mini_rooms r where r.status in('preparing','active')
   or (r.status='waiting' and r.kind='quick' and r.expires_at>clock_timestamp() and
    (r.fill_at<=clock_timestamp() or (select count(*) from public.bf_mini_seats s where s.room_id=r.id)>=r.capacity))
  order by r.updated_at limit 50) q
$$;
revoke all on function public.bf_online_action_core(text,jsonb),public.bf_mini_lobby_core(text,jsonb),
 public.bf_mini_quick_start(uuid,boolean) from public,anon,authenticated;
grant execute on function public.bf_mini_quick_start(uuid,boolean) to service_role;
revoke all on function public.bf_public_lobbies(text) from public,anon;
grant execute on function public.bf_public_lobbies(text) to authenticated;
notify pgrst,'reload schema';
commit;
