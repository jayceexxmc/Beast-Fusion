begin;
alter table public.bf_coin_events drop constraint bf_coin_events_kind_check;
alter table public.bf_coin_events add constraint bf_coin_events_kind_check
  check(kind in('match','level','hourly','daily','crate','minigame'));
create table public.bf_mini_rooms (
  id uuid primary key default gen_random_uuid(),game text not null check(game in('war','youknow','blackjack')),
  code text unique not null,invite_token text unique not null,host_id uuid references auth.users(id) on delete set null,
  capacity integer not null check(capacity in(2,4)),status text not null default 'waiting'
    check(status in('waiting','preparing','active','completed','closed')),
  state jsonb,version integer not null default 0,created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),expires_at timestamptz not null default now()+interval '1 hour'
);
create table public.bf_mini_seats (
  room_id uuid not null references public.bf_mini_rooms(id) on delete cascade,seat integer not null check(seat between 0 and 3),
  user_id uuid references auth.users(id) on delete set null,username text not null,is_bot boolean not null default false,
  control_bot boolean not null default false,ready boolean not null default false,bet integer not null default 10 check(bet between 1 and 100),
  last_seen_at timestamptz not null default now(),primary key(room_id,seat),unique(room_id,user_id),
  check((is_bot and user_id is null) or not is_bot)
);
create table public.bf_mini_receipts (
  room_id uuid not null references public.bf_mini_rooms(id) on delete cascade,user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,primary key(room_id,user_id,request_id)
);
create table public.bf_mini_events (
  id bigint generated always as identity primary key,room_id uuid not null references public.bf_mini_rooms(id) on delete cascade,
  version integer not null,created_at timestamptz not null default now()
);
create index bf_mini_event_room on public.bf_mini_events(room_id,id);
create index bf_mini_active on public.bf_mini_rooms(status,updated_at);
alter table public.bf_mini_rooms enable row level security;
alter table public.bf_mini_seats enable row level security;
alter table public.bf_mini_receipts enable row level security;
alter table public.bf_mini_events enable row level security;
revoke all on public.bf_mini_rooms,public.bf_mini_seats,public.bf_mini_receipts,public.bf_mini_events from public,anon,authenticated;
create function public.bf_mini_member(p_room uuid)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select auth.uid() is not null and exists(select 1 from public.bf_mini_seats where room_id=p_room and user_id=auth.uid())
$$;
grant select on public.bf_mini_events to authenticated;
create policy bf_mini_events_member on public.bf_mini_events for select to authenticated using(public.bf_mini_member(room_id));
do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    alter publication supabase_realtime add table public.bf_mini_events;
  end if;
end $$;
create function public.bf_mini_lobby(p_action text,p_payload jsonb)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid(); r public.bf_mini_rooms; s public.bf_mini_seats; rid uuid;
  game text; cap integer; n integer; slot integer; uname text; v_code text; token text; amount integer;
  names text[]:=array['Finn Tastic','Clawdia Banks','Otto Pilot','Shelly Shore','Bea Wilder','Ray Forest',
    'Chip Munkley','Rex Marks','Hazel Nutt','Don Keyes','Manny Fins','Perry Winkle','Will D. Beast','Sal Amander',
    'Lou Pine','Jay Walker','Moose Lee','Cat R. Pillar','Fern Tastic','Tess T. Duck','Skip Jack','Robin Meadows'];
begin
  if uid is null then raise exception 'Sign in to play'; end if;
  -- Serialize creation/joining per account to prevent simultaneous duplicate seats.
  perform pg_advisory_xact_lock(hashtextextended(uid::text,120));
  select username into uname from public.profiles where id=uid;
  if p_action in('create','join') then
    if exists(select 1 from public.bf_mini_seats occupied join public.bf_mini_rooms live on live.id=occupied.room_id
      where occupied.user_id=uid and (live.status in('preparing','active')
        or (live.status='waiting' and live.expires_at>clock_timestamp()))) then
      raise exception 'Leave or finish your current minigame first';
    end if;
  end if;
  if p_action='create' then
    game:=p_payload->>'game'; cap:=coalesce((p_payload->>'capacity')::integer,2);
    if game not in('war','youknow','blackjack') or game is null or cap not in(2,4) then raise exception 'Invalid minigame'; end if;
    if game='war' then cap:=2; end if;
    insert into public.bf_mini_rooms(game,code,invite_token,host_id,capacity)
      values(game,upper(substr(replace(gen_random_uuid()::text,'-',''),1,16)),
        replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),uid,cap) returning id into rid;
    insert into public.bf_mini_seats(room_id,seat,user_id,username) values(rid,0,uid,uname);
  elsif p_action='join' then
    v_code:=upper(trim(p_payload->>'code')); token:=p_payload->>'token';
    if (v_code is null or v_code!~'^[A-F0-9]{16}$') and (token is null or token!~'^[a-f0-9]{64}$') then raise exception 'Invalid room code or invite'; end if;
    select * into r from public.bf_mini_rooms
      where (v_code is not null and bf_mini_rooms.code=v_code) or (token is not null and invite_token=token) for update;
    if r.id is null or r.status<>'waiting' or r.expires_at<=clock_timestamp() then raise exception 'Invalid or expired room'; end if;
    rid:=r.id;
    select x into slot from generate_series(0,r.capacity-1) x
      left join public.bf_mini_seats occupied on occupied.room_id=rid and occupied.seat=x
      where occupied.seat is null or occupied.is_bot order by x limit 1;
    if slot is null then raise exception 'Room is full'; end if;
    delete from public.bf_mini_seats where room_id=rid and seat=slot and is_bot;
    insert into public.bf_mini_seats(room_id,seat,user_id,username) values(rid,slot,uid,uname);
  else
    rid:=(p_payload->>'room_id')::uuid;
    select * into r from public.bf_mini_rooms where id=rid for update;
    select * into s from public.bf_mini_seats where room_id=rid and user_id=uid;
    if r.id is null or s.user_id is null then raise exception 'Room membership required'; end if;
    if p_action='leave' then
      if r.status in('active','preparing') then
        update public.bf_mini_seats set control_bot=true,last_seen_at=clock_timestamp()-interval '1 hour' where room_id=rid and user_id=uid;
      else
        delete from public.bf_mini_seats where room_id=rid and user_id=uid;
        if r.host_id=uid then
          select user_id into uid from public.bf_mini_seats where room_id=rid and not is_bot order by seat limit 1;
          update public.bf_mini_rooms set host_id=uid,status=case when uid is null then 'closed' else status end where id=rid;
        end if;
      end if;
    else
      if r.status<>'waiting' then raise exception 'The roster is locked'; end if;
      if p_action='ready' then
        amount:=coalesce((p_payload->>'bet')::integer,s.bet);
        if amount not between 1 and 100 then raise exception 'Bet must be between 1 and 100 coins'; end if;
        update public.bf_mini_seats set ready=true,bet=amount where room_id=rid and user_id=uid;
      elsif p_action='fill_bots' then
        if r.host_id<>uid then raise exception 'Only the host can fill seats'; end if;
        for slot in 0..r.capacity-1 loop
          if not exists(select 1 from public.bf_mini_seats where room_id=rid and seat=slot) then
            select value into uname from unnest(names) value where not exists(
              select 1 from public.bf_mini_seats where room_id=rid and username=value) order by gen_random_uuid() limit 1;
            insert into public.bf_mini_seats(room_id,seat,username,is_bot,ready) values(rid,slot,uname,true,true);
          end if;
        end loop;
      elsif p_action='start' then
        if r.host_id<>uid then raise exception 'Only the host can start'; end if;
        select count(*) into n from public.bf_mini_seats where room_id=rid and ready;
        if n<>r.capacity then raise exception 'All seats must be filled and ready'; end if;
        if r.game='blackjack' then
          for s in select * from public.bf_mini_seats where room_id=rid and not is_bot order by user_id loop
            insert into public.bf_wallets(user_id) values(s.user_id) on conflict do nothing;
            perform 1 from public.bf_wallets where user_id=s.user_id and balance>=s.bet for update;
            if not found then raise exception 'A player has insufficient coins for their bet'; end if;
            insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
              values(s.user_id,'mini-bet:'||rid,'minigame',-s.bet,jsonb_build_object('game','blackjack','room_id',rid));
            update public.bf_wallets set balance=balance-s.bet,updated_at=clock_timestamp() where user_id=s.user_id;
          end loop;
        end if;
        update public.bf_mini_rooms set status='preparing' where id=rid;
      else raise exception 'Unknown lobby action'; end if;
    end if;
  end if;
  update public.bf_mini_rooms set version=version+1,updated_at=clock_timestamp() where id=rid;
  insert into public.bf_mini_events(room_id,version) select id,version from public.bf_mini_rooms where id=rid;
  return rid;
end $$;
-- Private state is available only to the trusted server, never PostgREST clients.
create function public.bf_mini_load(p_room uuid,p_uid uuid default null,p_request uuid default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_mini_rooms; seats jsonb;
begin
  select * into r from public.bf_mini_rooms where id=p_room;
  if r.id is null then raise exception 'Room not found'; end if;
  if p_uid is not null and not exists(select 1 from public.bf_mini_seats where room_id=p_room and user_id=p_uid) then
    raise exception 'Room membership required'; end if;
  if p_uid is not null then
    update public.bf_mini_seats set last_seen_at=clock_timestamp(),control_bot=false where room_id=p_room and user_id=p_uid;
  end if;
  select coalesce(jsonb_agg(to_jsonb(s) order by seat),'[]') into seats from public.bf_mini_seats s where room_id=p_room;
  return jsonb_build_object('room',to_jsonb(r),'seats',seats,'already_applied',
    exists(select 1 from public.bf_mini_receipts where room_id=p_room and user_id=p_uid and request_id=p_request));
end $$;
create function public.bf_mini_commit(p_room uuid,p_version integer,p_state jsonb,p_uid uuid default null,p_request uuid default null)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_mini_rooms; result jsonb; s public.bf_mini_seats; outcome text; amount integer;
begin
  select * into r from public.bf_mini_rooms where id=p_room for update;
  if r.id is null then raise exception 'Room not found'; end if;
  if r.version<>p_version then return false; end if;
  if r.status not in('preparing','active') or p_state->>'game'<>r.game then raise exception 'Game is not active'; end if;
  if p_request is not null then
    if p_uid is null or not exists(select 1 from public.bf_mini_seats where room_id=p_room and user_id=p_uid) then raise exception 'Membership required'; end if;
    if exists(select 1 from public.bf_mini_receipts where room_id=p_room and user_id=p_uid and request_id=p_request) then return false; end if;
    insert into public.bf_mini_receipts values(p_room,p_uid,p_request);
  end if;
  if jsonb_typeof(p_state->'results')='array' then
    if jsonb_array_length(p_state->'results')<>r.capacity then raise exception 'Invalid results'; end if;
    for s in select * from public.bf_mini_seats where room_id=p_room and not is_bot and user_id is not null order by user_id loop
      select value into result from jsonb_array_elements(p_state->'results') where (value->>'seat')::integer=s.seat;
      outcome:=result->>'outcome';
      if outcome is null or outcome not in('win','loss','draw') then raise exception 'Invalid result'; end if;
      amount:=case when r.game='blackjack' then case outcome when 'win' then s.bet*3 when 'draw' then s.bet else 0 end
        else case outcome when 'win' then 20 when 'draw' then 10 else 5 end end;
      if amount>0 then perform public.bf_credit_coins(s.user_id,'mini-result:'||p_room,'minigame',amount,
        jsonb_build_object('room_id',p_room,'game',r.game,'outcome',outcome,'bet',s.bet)); end if;
    end loop;
  end if;
  update public.bf_mini_rooms set state=p_state,version=version+1,updated_at=clock_timestamp(),
    status=case when jsonb_typeof(p_state->'results')='array' then 'completed' else 'active' end where id=p_room;
  insert into public.bf_mini_events(room_id,version) select id,version from public.bf_mini_rooms where id=p_room;
  return true;
end $$;
create function public.bf_mini_pending()
returns jsonb language sql security definer set search_path=public,pg_temp as $$
  select coalesce(jsonb_agg(id),'[]') from (select id from public.bf_mini_rooms where status in('preparing','active') order by updated_at limit 50) r
$$;
create function public.bf_mini_animals()
returns jsonb language sql security definer set search_path=public,pg_temp as $$
  select jsonb_agg(jsonb_build_object('name',coalesce(s.name,a.name),'element',a.element,'art_seed',a.art_seed,
    'shared_image_path',s.image_path)) from (select * from public.bf_animal_catalog order by random() limit 120) a
    left join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
$$;
revoke all on function public.bf_mini_load(uuid,uuid,uuid),public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid),
  public.bf_mini_pending(),public.bf_mini_animals() from public,anon,authenticated;
grant execute on function public.bf_mini_load(uuid,uuid,uuid),public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid),
  public.bf_mini_pending(),public.bf_mini_animals() to service_role;
revoke all on function public.bf_mini_member(uuid),public.bf_mini_lobby(text,jsonb) from public,anon;
grant execute on function public.bf_mini_member(uuid),public.bf_mini_lobby(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
