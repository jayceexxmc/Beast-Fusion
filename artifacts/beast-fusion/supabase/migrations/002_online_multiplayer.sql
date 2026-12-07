-- Additive online play. Apply after 001_beast_fusion.sql. No existing data is deleted.
begin;
create extension if not exists pgcrypto;
-- Supabase commonly installs pgcrypto in "extensions", while local Postgres
-- commonly installs it in "public". Bind wrappers to the actual extension schema.
do $$ declare ns text; begin
  select n.nspname into ns from pg_extension e join pg_namespace n on n.oid=e.extnamespace where e.extname='pgcrypto';
  execute format('create or replace function public.bf_random_bytes(p_count integer) returns bytea language sql volatile set search_path=pg_catalog,pg_temp as %L',
    'select '||quote_ident(ns)||'.gen_random_bytes(p_count)');
  execute format('create or replace function public.bf_hash_token(p_token text) returns text language sql immutable set search_path=pg_catalog,pg_temp as %L',
    'select encode('||quote_ident(ns)||'.digest(p_token,''sha256''),''hex'')');
end $$;

create table if not exists public.bf_rooms (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('private','quick')),
  mode text not null check (mode in ('1v1','2v2','battle-royale')),
  host_id uuid not null references auth.users(id),
  code text not null unique default upper(encode(public.bf_random_bytes(8),'hex')),
  difficulty text not null check (difficulty in ('easy','normal','hard')),
  status text not null default 'waiting' check (status in ('waiting','active','completed','closed')),
  auto_fill boolean not null default true,
  wait_seconds integer not null check (wait_seconds between 5 and 180),
  turn_seconds integer not null check (turn_seconds between 10 and 120),
  grace_seconds integer not null check (grace_seconds between 15 and 180),
  schedule jsonb not null,
  fill_at timestamptz not null,
  expires_at timestamptz not null default now()+interval '2 hours',
  created_at timestamptz not null default now(),
  worker_checked_at timestamptz not null default now(),
  version bigint not null default 0
);
alter table public.bf_rooms add column if not exists worker_checked_at timestamptz not null default now();
create table if not exists public.bf_invites (
  room_id uuid primary key references public.bf_rooms(id) on delete cascade,
  token text not null default encode(public.bf_random_bytes(32),'hex'),
  token_hash text not null unique,
  expires_at timestamptz not null default now()+interval '1 hour',
  revoked boolean not null default false
);
-- Seats become the immutable participant roster at match start. Decks stay private.
create table if not exists public.bf_seats (
  room_id uuid not null references public.bf_rooms(id) on delete cascade,
  seat integer not null check (seat between 0 and 3),
  user_id uuid references auth.users(id),
  username text not null,
  avatar_url text,
  is_bot boolean not null,
  bot_controlled boolean not null default false,
  team integer not null,
  deck_id uuid,
  deck jsonb not null check (jsonb_array_length(deck)=12),
  last_seen timestamptz not null default now(),
  primary key(room_id,seat),
  unique(room_id,user_id),
  check ((is_bot and user_id is null) or (not is_bot and user_id is not null))
);
create table if not exists public.bf_activity (
  user_id uuid primary key references auth.users(id) on delete cascade,
  room_id uuid not null references public.bf_rooms(id) on delete cascade
);
create table if not exists public.bf_queue (
  user_id uuid primary key references auth.users(id) on delete cascade,
  room_id uuid not null references public.bf_rooms(id) on delete cascade,
  mode text not null,
  joined_at timestamptz not null default now()
);
create table if not exists public.bf_matches (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null unique references public.bf_rooms(id),
  turn integer not null default 1 check (turn between 1 and 6),
  state text not null default 'choosing' check (state in ('choosing','revealing','completed')),
  deadline timestamptz not null,
  reveal_until timestamptz,
  scores integer[] not null,
  last_reveal jsonb,
  winners integer[] not null default '{}',
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  version bigint not null default 0
);
create table if not exists public.bf_turns (
  match_id uuid not null references public.bf_matches(id),
  turn integer not null check (turn between 1 and 6),
  reveal jsonb not null,
  created_at timestamptz not null default now(),
  primary key(match_id,turn)
);
-- Never granted to clients or published to Realtime.
create table if not exists public.bf_submissions (
  match_id uuid not null references public.bf_matches(id),
  turn integer not null check (turn between 1 and 6),
  seat integer not null,
  slot integer not null check (slot between 0 and 11),
  automatic boolean not null default false,
  created_at timestamptz not null default now(),
  primary key(match_id,turn,seat),
  unique(match_id,seat,slot)
);
create table if not exists public.bf_rewards (
  match_id uuid not null references public.bf_matches(id),
  user_id uuid not null references auth.users(id),
  xp integer not null check (xp in (40,70,100,120)),
  outcome text not null check (outcome in ('win','loss','draw')),
  level_before integer not null,
  level_after integer not null,
  created_at timestamptz not null default now(),
  primary key(match_id,user_id)
);
create table if not exists public.bf_events (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.bf_rooms(id),
  message text not null,
  created_at timestamptz not null default now()
);
create table if not exists public.bf_worker_state (
  id boolean primary key default true check (id),
  last_seen timestamptz not null
);
create index if not exists bf_waiting_rooms on public.bf_rooms(mode,created_at) where status='waiting';
create index if not exists bf_seats_user on public.bf_seats(user_id,room_id);

create or replace function public.bf_member(p_room uuid)
returns boolean language sql stable security definer set search_path=public,pg_temp
as $$ select auth.uid() is not null and exists(
  select 1 from public.bf_seats where room_id=p_room and user_id=auth.uid()
) $$;

create or replace function public.bf_capacity(p_mode text)
returns integer language sql immutable as $$ select case when p_mode='1v1' then 2 else 4 end $$;

create or replace function public.bf_deck(p_user uuid,p_deck uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.decks; c jsonb; q record; owned integer;
begin
  select * into d from public.decks where id=p_deck and owner_id=p_user;
  if d.id is null or cardinality(d.card_ids)<>12 then raise exception 'Choose a valid saved 12-card deck'; end if;
  for q in select id,count(*) n from unnest(d.card_ids) id group by id loop
    select copies into owned from public.cards where id=q.id and owner_id=p_user;
    if owned is null or q.n>owned then raise exception 'Deck contains unowned cards or too many copies'; end if;
  end loop;
  select jsonb_agg(jsonb_build_object('slot',x.n-1,'id',c.id,'owner_id',c.owner_id,
    'name',c.name,'element',c.element,'power',c.power,'category',c.category,
    'image_path',c.image_path,'crop_x',c.crop_x,'crop_y',c.crop_y) order by x.n)
  into c from unnest(d.card_ids) with ordinality x(id,n)
  join public.cards c on c.id=x.id and c.owner_id=p_user;
  if jsonb_array_length(coalesce(c,'[]'))<>12 then raise exception 'Deck no longer has 12 owned cards'; end if;
  return c;
end $$;

create or replace function public.bf_check_schedule(p_schedule jsonb)
returns jsonb language plpgsql immutable set search_path=public,pg_temp as $$
declare s jsonb := coalesce(p_schedule,
 '[{"biome":"Air","rank":"Highest"},{"biome":"Water","rank":"Lowest"},{"biome":"Earth","rank":"Highest"},{"biome":"Air","rank":"Lowest"},{"biome":"Earth","rank":"Highest"},{"biome":"Water","rank":"Lowest"}]'); c jsonb;
begin
  if jsonb_typeof(s)<>'array' or jsonb_array_length(s)<>6 then raise exception 'Exactly six challenges are required'; end if;
  for c in select value from jsonb_array_elements(s) loop
    if coalesce(c->>'biome','') not in ('Air','Water','Earth') or coalesce(c->>'rank','') not in ('Highest','Lowest') then
      raise exception 'Invalid challenge schedule';
    end if;
  end loop;
  return s;
end $$;

create or replace function public.bf_bot_name(p_room uuid)
returns text language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare names text[] := array[
 'Otis Featherstone','Bea Verly','Finley Gillmore','Kit Foxworth','Holly Hawkley',
 'Leo Purrington','Wren D. Flight','Shelly Turtlington','Buck Antlerson','Robin Nestwell',
 'Dawn Fawnley','Ray Stingwell','Al Paca','Deerick Woods','Perry Winkle',
 'Ivy Leaguer','Fern McFrond','Barry Beakman','Gale Wingfield','Manny Tadpole',
 'Clawrence Paws','Elle E. Phant','Lyle Scaleheart','Wally Walrusson','Moe Squito',
 'Basil Leaferton','Talon Twister','Cora Reefington','Chip Monkley','Hazel Nuttley',
 'Reed Riverbank','Daisy Pollen','Sandy Clawsworth','Gus Gooseberry','Penny Penguinson',
 'Quinn Featherly','Rex T. Angle','Dotty Dalmaton','Flo Riverstone','Nora Narwhal',
 'Wade Ponderson','Fawn D. Meadow','Ben D. Branch','Pearl Musselton','Sal A. Mander',
 'Mira Catwell','Gordon Gecko','Willow Wiseman','Ace Badgerton','Jack Rabbiton',
 'Drew Peacockley','Ash Saplington','Cleo Caterpiller','Duke Duckworth','Tess Ternley',
 'Rory Lionhart','Maude Motherton','Paula Polarson','Hank Hedgeworth','Luna Lupington',
 'Bram Brambleton','June Bugley','Tim Burr','Pip Squeakley','Kara Caribou','Fletcher Fletch'
]; n text;
begin
  select v into n from unnest(names) v where not exists(
    select 1 from public.bf_seats where room_id=p_room and lower(username)=lower(v)
  ) order by random() limit 1;
  if n is null then raise exception 'Bot name pool exhausted'; end if;
  return n;
end $$;

create or replace function public.bf_fill(p_room uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_rooms; d jsonb; i integer;
begin
  select * into r from public.bf_rooms where id=p_room for update;
  if r.status<>'waiting' then raise exception 'Roster is locked'; end if;
  select deck into d from public.bf_seats where room_id=p_room and not is_bot order by seat limit 1;
  if d is null then raise exception 'At least one human must remain in the room'; end if;
  for i in 0..public.bf_capacity(r.mode)-1 loop
    if not exists(select 1 from public.bf_seats where room_id=p_room and seat=i) then
      insert into public.bf_seats(room_id,seat,username,is_bot,team,deck)
      values(p_room,i,public.bf_bot_name(p_room),true,case when r.mode='2v2' then mod(i,2) else i end,d);
    end if;
  end loop;
  update public.bf_rooms set version=version+1 where id=p_room;
end $$;

create or replace function public.bf_start(p_room uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_rooms; s public.bf_seats;
begin
  select * into r from public.bf_rooms where id=p_room for update;
  if r.status<>'waiting' then raise exception 'Room is no longer waiting'; end if;
  if (select count(*) from public.bf_seats where room_id=p_room)<>public.bf_capacity(r.mode) then
    raise exception 'Fill the remaining seats before starting';
  end if;
  for s in select * from public.bf_seats where room_id=p_room and not is_bot loop
    update public.bf_seats set deck=public.bf_deck(s.user_id,s.deck_id) where room_id=p_room and seat=s.seat;
  end loop;
  update public.bf_rooms set status='active',version=version+1 where id=p_room;
  update public.bf_invites set revoked=true where room_id=p_room;
  delete from public.bf_queue where room_id=p_room;
  insert into public.bf_matches(room_id,deadline,scores)
    values(p_room,clock_timestamp()+make_interval(secs=>r.turn_seconds),array_fill(0,array[public.bf_capacity(r.mode)]));
  insert into public.bf_events(room_id,message) values(p_room,'Match ready. The roster and all 12-card decks are now locked.');
end $$;

-- Bot decisions use their own remaining deck, public scores and previous reveals.
-- They NEVER query this turn's human submissions or unrevealed opponent decks.
create or replace function public.bf_bot_slot(p_match uuid,p_seat integer)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.bf_matches; r public.bf_rooms; d jsonb; c jsonb; ch jsonb; future jsonb;
  best_slot integer; best_value numeric := -1000; value numeric; future_value numeric; p numeric;
  likely numeric; own_score integer; rival_score integer; i integer; v numeric;
begin
  select * into m from public.bf_matches where id=p_match;
  select * into r from public.bf_rooms where id=m.room_id;
  select deck into d from public.bf_seats where room_id=r.id and seat=p_seat;
  ch:=r.schedule->(m.turn-1);
  if r.difficulty='easy' then
    select (x->>'slot')::integer into best_slot from jsonb_array_elements(d) x
    where not exists(select 1 from public.bf_submissions where match_id=p_match and seat=p_seat and slot=(x->>'slot')::integer)
    order by random() limit 1;
    return best_slot;
  end if;
  select coalesce(avg((card->>'power')::numeric),5) into likely
    from public.bf_turns t cross join lateral jsonb_array_elements(t.reveal->'cards') card
    where t.match_id=p_match and (card->>'seat')::integer<>p_seat
      and (r.mode<>'2v2' or mod((card->>'seat')::integer,2)<>mod(p_seat,2));
  own_score:=m.scores[p_seat+1];
  select coalesce(max(score),0) into rival_score from unnest(m.scores) score;
  if r.mode='2v2' then
    own_score:=m.scores[p_seat+1]+m.scores[mod(p_seat+2,4)+1];
    rival_score:=m.scores[mod(p_seat+1,4)+1]+m.scores[mod(p_seat+3,4)+1];
  end if;
  for c in select x from jsonb_array_elements(d) x where not exists(
    select 1 from public.bf_submissions where match_id=p_match and seat=p_seat and slot=(x->>'slot')::integer
  ) loop
    p:=(c->>'power')::numeric;
    value:=case when c->>'element'=ch->>'biome' then 1 else 0 end+
      case when ch->>'rank'='Highest' then p/10 else (10-p)/10 end+
      case when own_score<rival_score and c->>'element'=ch->>'biome' then 0.05 else 0 end;
    if r.difficulty='hard' then
      future_value:=0;
      if m.turn<6 then
        for i in m.turn..5 loop
          future:=r.schedule->i;
          v:=case when c->>'element'=future->>'biome' then 1 else 0 end+
            case when future->>'rank'='Highest' then p/10 else (10-p)/10 end;
          future_value:=greatest(future_value,v);
        end loop;
      end if;
      value:=value-future_value*0.35+
        case when (ch->>'rank'='Highest' and p>=likely) or (ch->>'rank'='Lowest' and p<=likely) then 0.3 else 0 end+
        case when own_score<rival_score and c->>'element'=ch->>'biome' then 0.2 else 0 end;
    end if;
    value:=value+random()*0.03;
    if value>best_value then best_value:=value; best_slot:=(c->>'slot')::integer; end if;
  end loop;
  return best_slot;
end $$;

create or replace function public.bf_score(p_cards jsonb,p_challenge jsonb)
returns integer[] language plpgsql immutable set search_path=public,pg_temp as $$
declare points integer[]:=array_fill(0,array[jsonb_array_length(p_cards)]); c jsonb; best integer; i integer;
begin
  select case when p_challenge->>'rank'='Highest' then max((x->>'power')::integer)
    else min((x->>'power')::integer) end into best from jsonb_array_elements(p_cards) x;
  for c in select value from jsonb_array_elements(p_cards) loop
    i:=(c->>'seat')::integer+1;
    points[i]:=case when c->>'element'=p_challenge->>'biome' then 1 else 0 end+
      case when (c->>'power')::integer=best then 1 else 0 end;
  end loop;
  return points;
end $$;

create or replace function public.bf_reward(p_match uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.bf_matches; r public.bf_rooms; s public.bf_seats; top integer; a integer; b integer;
  v_winners integer[]:='{}'; v_xp integer; v_outcome text; before_level integer; after_level integer; added integer;
begin
  select * into m from public.bf_matches where id=p_match for update;
  if m.state<>'completed' then raise exception 'Match is not complete'; end if;
  select * into r from public.bf_rooms where id=m.room_id;
  if r.mode='2v2' then
    a:=m.scores[1]+m.scores[3]; b:=m.scores[2]+m.scores[4];
    v_winners:=case when a=b then array[0,1,2,3] when a>b then array[0,2] else array[1,3] end;
  else
    select max(x) into top from unnest(m.scores) x;
    select array_agg(i-1 order by i) into v_winners from generate_subscripts(m.scores,1) i where m.scores[i]=top;
  end if;
  update public.bf_matches set winners=v_winners where id=p_match;
  for s in select * from public.bf_seats where room_id=r.id and not is_bot order by user_id loop
    v_outcome:=case when s.seat=any(v_winners) then
      case when (r.mode='2v2' and cardinality(v_winners)=4) or (r.mode<>'2v2' and cardinality(v_winners)>1) then 'draw' else 'win' end else 'loss' end;
    v_xp:=case when v_outcome='draw' then 70 when v_outcome='loss' then 40 when r.mode='battle-royale' then 120 else 100 end;
    select level into before_level from public.profiles where id=s.user_id for update;
    after_level:=public.level_for_xp((select total_xp from public.profiles where id=s.user_id)+v_xp);
    insert into public.bf_rewards(match_id,user_id,xp,outcome,level_before,level_after)
      values(p_match,s.user_id,v_xp,v_outcome,before_level,after_level) on conflict do nothing;
    get diagnostics added=row_count;
    if added=1 then
      update public.profiles set total_xp=total_xp+v_xp,level=after_level,
        wins=wins+case when v_outcome='win' then 1 else 0 end,
        losses=losses+case when v_outcome='loss' then 1 else 0 end,
        matches_played=matches_played+1 where id=s.user_id;
    end if;
  end loop;
  update public.bf_rooms set status='completed',version=version+1 where id=r.id;
  delete from public.bf_activity where room_id=r.id;
  delete from public.bf_queue where room_id=r.id;
end $$;

create or replace function public.bf_resolve(p_match uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.bf_matches; r public.bf_rooms; cards jsonb; points integer[]; v_scores integer[]; result jsonb; i integer;
begin
  select * into m from public.bf_matches where id=p_match for update;
  if m.state<>'choosing' then return; end if;
  select * into r from public.bf_rooms where id=m.room_id;
  if (select count(*) from public.bf_submissions where match_id=p_match and turn=m.turn)<>public.bf_capacity(r.mode) then return; end if;
  select jsonb_agg(card||jsonb_build_object('seat',s.seat,'automatic',x.automatic) order by s.seat)
    into cards from public.bf_submissions x join public.bf_seats s on s.room_id=r.id and s.seat=x.seat
    cross join lateral jsonb_array_elements(s.deck) card
    where x.match_id=p_match and x.turn=m.turn and (card->>'slot')::integer=x.slot;
  points:=public.bf_score(cards,r.schedule->(m.turn-1)); v_scores:=m.scores;
  for i in 1..array_length(points,1) loop v_scores[i]:=v_scores[i]+points[i]; end loop;
  result:=jsonb_build_object('turn',m.turn,'cards',cards,'points',to_jsonb(points),'scores',to_jsonb(v_scores),'challenge',r.schedule->(m.turn-1));
  insert into public.bf_turns(match_id,turn,reveal) values(p_match,m.turn,result);
  update public.bf_matches set scores=v_scores,last_reveal=result,version=version+1,
    state=case when m.turn=6 then 'completed' else 'revealing' end,
    reveal_until=clock_timestamp()+interval '2 seconds',
    completed_at=case when m.turn=6 then clock_timestamp() else null end where id=p_match;
  if m.turn=6 then perform public.bf_reward(p_match); end if;
end $$;

create or replace function public.bf_online_state(p_room_id uuid default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare rid uuid:=p_room_id; r public.bf_rooms; m public.bf_matches; me public.bf_seats; seats jsonb; hand jsonb; reward jsonb; events jsonb; token text;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  if rid is null then select room_id into rid from public.bf_activity where user_id=auth.uid(); end if;
  if rid is null then return null; end if;
  if not public.bf_member(rid) then raise exception 'Room not found or access denied'; end if;
  select * into r from public.bf_rooms where id=rid for share;
  if not public.bf_member(rid) then raise exception 'Room not found or access denied'; end if;
  select * into m from public.bf_matches where room_id=rid for share;
  select * into me from public.bf_seats where room_id=rid and user_id=auth.uid();
  select coalesce(jsonb_agg(jsonb_build_object('seat',s.seat,'user_id',s.user_id,'username',s.username,'avatar_url',s.avatar_url,
    'is_bot',s.is_bot,'bot_controlled',s.bot_controlled,'team',s.team,
    'connected',s.is_bot or (s.last_seen>clock_timestamp()-make_interval(secs=>r.grace_seconds) and not s.bot_controlled),
    'submitted',exists(select 1 from public.bf_submissions where match_id=m.id and turn=m.turn and seat=s.seat)
  ) order by s.seat),'[]') into seats from public.bf_seats s where s.room_id=rid;
  select coalesce(jsonb_agg(c order by (c->>'slot')::integer),'[]') into hand from jsonb_array_elements(me.deck) c
    where not exists(select 1 from public.bf_submissions x where x.match_id=m.id and x.seat=me.seat
      and x.slot=(c->>'slot')::integer and (x.turn<m.turn or (m.state<>'choosing' and x.turn=m.turn)));
  select to_jsonb(x)-'user_id'-'match_id' into reward from public.bf_rewards x where match_id=m.id and user_id=auth.uid();
  select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]') into events from
    (select id,message,created_at from public.bf_events where room_id=rid order by id desc limit 12) e;
  if r.host_id=auth.uid() then select i.token into token from public.bf_invites i where room_id=rid and not revoked and expires_at>now(); end if;
  return jsonb_build_object('server_time',clock_timestamp(),'worker_last_seen',(select last_seen from public.bf_worker_state where id),
    'room',to_jsonb(r)||jsonb_build_object('capacity',public.bf_capacity(r.mode),'invite_token',token),
    'seats',seats,'self',jsonb_build_object('seat',me.seat,'hand',hand,'bot_controlled',me.bot_controlled,
      'submitted',exists(select 1 from public.bf_submissions where match_id=m.id and turn=m.turn and seat=me.seat)),
    'match',case when m.id is null then null else to_jsonb(m) end,'events',events,'reward',reward);
end $$;

create or replace function public.bf_online_action(p_action text,p_payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid(); rid uuid; r public.bf_rooms; m public.bf_matches; me public.bf_seats;
  profile public.profiles; v_deck_id uuid; v_deck jsonb; v_mode text; v_difficulty text; wait_time integer;
  turn_time integer; grace integer; v_auto_fill boolean; i integer; target integer; token text; existing_slot integer; v_schedule jsonb;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  -- Serializes this account's queue/join actions, preventing duplicate activity.
  perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
  if p_action in ('quick_match','create_room','join') then
    select room_id into rid from public.bf_activity where user_id=uid;
    if rid is not null then
      if p_action='quick_match' then return public.bf_online_state(rid); end if;
      raise exception 'Leave your current lobby or complete your active match first';
    end if;
    v_deck_id:=(p_payload->>'deck_id')::uuid; v_deck:=public.bf_deck(uid,v_deck_id);
    select * into profile from public.profiles where id=uid;
    if profile.id is null then raise exception 'Initialize your profile first'; end if;
    if p_action='join' then
      select x.* into r from public.bf_rooms x where x.kind='private' and (
        (coalesce(p_payload->>'code','')<>'' and x.code=upper(trim(p_payload->>'code'))) or
        exists(select 1 from public.bf_invites v where v.room_id=x.id and not v.revoked and v.expires_at>now()
          and v.token_hash=public.bf_hash_token(coalesce(p_payload->>'token','')))
      ) for update;
      if r.id is null then raise exception 'Invalid or expired room code or invite'; end if;
      if r.status<>'waiting' or r.expires_at<=now() then raise exception 'This room is closed or its match has already started'; end if;
      rid:=r.id;
    else
      v_mode:=coalesce(p_payload->>'mode','1v1'); v_difficulty:=coalesce(p_payload->>'difficulty','normal');
      wait_time:=coalesce((p_payload->>'wait_seconds')::integer,30);
      turn_time:=coalesce((p_payload->>'turn_seconds')::integer,30);
      grace:=coalesce((p_payload->>'grace_seconds')::integer,30);
      v_auto_fill:=case when p_action='quick_match' then true else coalesce((p_payload->>'auto_fill')::boolean,true) end;
      if v_mode not in ('1v1','2v2','battle-royale') or v_difficulty not in ('easy','normal','hard') then raise exception 'Invalid mode or difficulty'; end if;
      if wait_time not between 5 and 180 or turn_time not between 10 and 120 or grace not between 15 and 180 then raise exception 'Invalid waiting, turn or grace time'; end if;
      v_schedule:=public.bf_check_schedule(p_payload->'schedule');
      if p_action='quick_match' then
        perform pg_advisory_xact_lock(hashtextextended('beast-queue-'||v_mode,0));
        select x.* into r from public.bf_rooms x where x.kind='quick' and x.mode=v_mode and x.status='waiting'
          and x.fill_at>clock_timestamp() and x.expires_at>now()
          and (select count(*) from public.bf_seats where room_id=x.id)<public.bf_capacity(v_mode)
          order by x.created_at limit 1 for update;
        rid:=r.id;
      end if;
      if rid is null then
        insert into public.bf_rooms(kind,mode,host_id,difficulty,auto_fill,wait_seconds,turn_seconds,grace_seconds,schedule,fill_at)
          values(case when p_action='quick_match' then 'quick' else 'private' end,v_mode,uid,v_difficulty,v_auto_fill,wait_time,turn_time,grace,v_schedule,
            clock_timestamp()+make_interval(secs=>wait_time)) returning * into r;
        rid:=r.id;
        if r.kind='private' then
          token:=encode(public.bf_random_bytes(32),'hex');
          insert into public.bf_invites(room_id,token,token_hash) values(rid,token,public.bf_hash_token(token));
        end if;
      end if;
    end if;
    select n into i from generate_series(0,public.bf_capacity(r.mode)-1) n
      where not exists(select 1 from public.bf_seats where room_id=rid and seat=n) order by n limit 1;
    if i is null then raise exception 'This room is full'; end if;
    insert into public.bf_seats(room_id,seat,user_id,username,avatar_url,is_bot,team,deck_id,deck)
      values(rid,i,uid,profile.username,profile.avatar_url,false,case when r.mode='2v2' then mod(i,2) else i end,v_deck_id,v_deck);
    insert into public.bf_activity(user_id,room_id) values(uid,rid);
    if r.kind='quick' then insert into public.bf_queue(user_id,room_id,mode) values(uid,rid,r.mode); end if;
    insert into public.bf_events(room_id,message) values(rid,profile.username||' joined the lobby.');
    update public.bf_rooms set version=version+1 where id=rid;
    if r.kind='quick' and (select count(*) from public.bf_seats where room_id=rid)=public.bf_capacity(r.mode) then perform public.bf_start(rid); end if;
    return public.bf_online_state(rid);
  end if;
  rid:=(p_payload->>'room_id')::uuid;
  select * into r from public.bf_rooms where id=rid for update;
  select * into me from public.bf_seats where room_id=rid and user_id=uid;
  if r.id is null or me.user_id is null then raise exception 'Room not found or access denied'; end if;
  if p_action='heartbeat' then
    if me.bot_controlled and r.status='active' then
      insert into public.bf_events(room_id,message) values(rid,me.username||' reconnected. Human control restored for the next available choice.');
    end if;
    update public.bf_seats set last_seen=clock_timestamp(),bot_controlled=false where room_id=rid and user_id=uid;
    return public.bf_online_state(rid);
  end if;
  if p_action='submit' then
    select * into m from public.bf_matches where room_id=rid for update;
    if r.status<>'active' or m.state<>'choosing' or p_payload->>'turn' is null or m.turn<>(p_payload->>'turn')::integer then raise exception 'This turn is no longer accepting choices'; end if;
    if clock_timestamp()>=m.deadline then raise exception 'Turn timer expired; the server will choose automatically'; end if;
    target:=(p_payload->>'slot')::integer;
    if target is null or not exists(select 1 from jsonb_array_elements(me.deck) c where (c->>'slot')::integer=target) then raise exception 'Card is not in your match deck'; end if;
    select slot into existing_slot from public.bf_submissions where match_id=m.id and turn=m.turn and seat=me.seat;
    if existing_slot is not null then
      if existing_slot=target then return public.bf_online_state(rid); end if;
      raise exception 'Your choice is already locked';
    end if;
    if exists(select 1 from public.bf_submissions where match_id=m.id and seat=me.seat and slot=target) then raise exception 'Played cards cannot be reused'; end if;
    insert into public.bf_submissions(match_id,turn,seat,slot) values(m.id,m.turn,me.seat,target);
    update public.bf_seats set last_seen=clock_timestamp() where room_id=rid and user_id=uid;
    update public.bf_matches set version=version+1 where id=m.id;
    perform public.bf_resolve(m.id);
    return public.bf_online_state(rid);
  end if;
  if r.status<>'waiting' then raise exception 'The roster is locked. Reconnect to finish your active match.'; end if;
  if p_action='deck' then
    v_deck_id:=(p_payload->>'deck_id')::uuid; v_deck:=public.bf_deck(uid,v_deck_id);
    update public.bf_seats set deck=v_deck,deck_id=v_deck_id where room_id=rid and user_id=uid;
  elsif p_action='leave' then
    delete from public.bf_seats where room_id=rid and user_id=uid;
    delete from public.bf_activity where user_id=uid;
    delete from public.bf_queue where user_id=uid;
    insert into public.bf_events(room_id,message) values(rid,me.username||' left the lobby.');
    if r.host_id=uid then
      select user_id into r.host_id from public.bf_seats where room_id=rid and not is_bot order by seat limit 1;
      update public.bf_rooms set host_id=coalesce(r.host_id,uid),status=case when r.host_id is null then 'closed' else 'waiting' end,version=version+1 where id=rid;
    else update public.bf_rooms set version=version+1 where id=rid; end if;
    return null;
  elsif p_action='start_with_bots' and r.kind='quick' then
    perform public.bf_fill(rid); perform public.bf_start(rid);
  else
    if r.host_id<>uid then raise exception 'Only the host can manage this lobby'; end if;
    if p_action='start_with_bots' then perform public.bf_fill(rid); perform public.bf_start(rid);
    elsif p_action='fill_bots' then perform public.bf_fill(rid);
    elsif p_action='start' then perform public.bf_start(rid);
    elsif p_action='remove' then
      target:=(p_payload->>'seat')::integer;
      if target=me.seat then raise exception 'Use Leave to depart safely'; end if;
      delete from public.bf_activity where room_id=rid and user_id=(select user_id from public.bf_seats where room_id=rid and seat=target);
      delete from public.bf_queue where room_id=rid and user_id=(select user_id from public.bf_seats where room_id=rid and seat=target);
      delete from public.bf_seats where room_id=rid and seat=target;
      insert into public.bf_events(room_id,message) values(rid,'The host removed a lobby member.');
    elsif p_action='close' then
      update public.bf_rooms set status='closed',version=version+1 where id=rid;
      update public.bf_invites set revoked=true where room_id=rid;
      delete from public.bf_activity where room_id=rid; delete from public.bf_queue where room_id=rid;
      return null;
    else raise exception 'Unknown lobby action'; end if;
  end if;
  update public.bf_rooms set version=version+1 where id=rid;
  return public.bf_online_state(rid);
end $$;

-- Only the trusted API-server worker may call this. Browsers cannot resolve timers,
-- generate bot submissions or reward XP.
create or replace function public.bf_worker_tick()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_rooms; m public.bf_matches; s public.bf_seats; host uuid; v_slot integer; processed integer:=0;
begin
  if not pg_try_advisory_xact_lock(4823159021::bigint) then return '{"busy":true}'; end if;
  insert into public.bf_worker_state(id,last_seen) values(true,clock_timestamp()) on conflict(id) do update set last_seen=excluded.last_seen;
  for r in select * from public.bf_rooms where status='waiting' order by worker_checked_at limit 100 for update skip locked loop
    update public.bf_rooms set worker_checked_at=clock_timestamp() where id=r.id;
    for s in select * from public.bf_seats where room_id=r.id and not is_bot and last_seen<clock_timestamp()-make_interval(secs=>r.grace_seconds) loop
      delete from public.bf_activity where user_id=s.user_id; delete from public.bf_queue where user_id=s.user_id;
      delete from public.bf_seats where room_id=r.id and seat=s.seat;
      insert into public.bf_events(room_id,message) values(r.id,s.username||' disconnected from the lobby.');
      update public.bf_rooms set version=version+1 where id=r.id;
    end loop;
    select user_id into host from public.bf_seats where room_id=r.id and not is_bot order by seat limit 1;
    if host is null or r.expires_at<=clock_timestamp() then
      update public.bf_rooms set status='closed',version=version+1 where id=r.id;
      update public.bf_invites set revoked=true where room_id=r.id;
      delete from public.bf_activity where room_id=r.id; delete from public.bf_queue where room_id=r.id;
    else
      if not exists(select 1 from public.bf_seats where room_id=r.id and user_id=r.host_id) then
        update public.bf_rooms set host_id=host,version=version+1 where id=r.id;
        insert into public.bf_events(room_id,message) values(r.id,'Host privileges transferred to a connected player.');
      end if;
      if r.auto_fill and r.fill_at<=clock_timestamp() then
        begin perform public.bf_fill(r.id); perform public.bf_start(r.id);
        exception when others then
          update public.bf_rooms set fill_at=clock_timestamp()+interval '5 seconds',version=version+1 where id=r.id;
          insert into public.bf_events(room_id,message) values(r.id,'Could not start: a saved deck may have changed. Choose a valid deck or leave the lobby.');
        end;
      end if;
    end if;
  end loop;
  for r in select * from public.bf_rooms where status='active' order by worker_checked_at limit 100 for update skip locked loop
    update public.bf_rooms set worker_checked_at=clock_timestamp() where id=r.id;
    select * into m from public.bf_matches where room_id=r.id for update;
    if m.id is null or m.state='completed' then continue; end if;
    for s in select * from public.bf_seats where room_id=r.id and not is_bot and not bot_controlled
      and last_seen<clock_timestamp()-make_interval(secs=>r.grace_seconds) loop
      update public.bf_seats set bot_controlled=true where room_id=r.id and seat=s.seat;
      insert into public.bf_events(room_id,message) values(r.id,s.username||' exceeded the reconnect grace period. A bot is now controlling this seat.');
      update public.bf_rooms set version=version+1 where id=r.id;
    end loop;
    if m.state='revealing' then
      if m.reveal_until<=clock_timestamp() then
        update public.bf_matches set turn=turn+1,state='choosing',deadline=clock_timestamp()+make_interval(secs=>r.turn_seconds),
          reveal_until=null,version=version+1 where id=m.id;
      end if;
      continue;
    end if;
    for s in select * from public.bf_seats where room_id=r.id order by seat loop
      if not exists(select 1 from public.bf_submissions where match_id=m.id and turn=m.turn and seat=s.seat) then
        v_slot:=null;
        if s.is_bot or s.bot_controlled then v_slot:=public.bf_bot_slot(m.id,s.seat);
        elsif m.deadline<=clock_timestamp() then
          -- Timeout rule: first remaining original deck slot, independent of Power.
          select (c->>'slot')::integer into v_slot from jsonb_array_elements(s.deck) c where not exists(
            select 1 from public.bf_submissions where match_id=m.id and seat=s.seat and slot=(c->>'slot')::integer
          ) order by (c->>'slot')::integer limit 1;
        end if;
        if v_slot is not null then
          insert into public.bf_submissions(match_id,turn,seat,slot,automatic) values(m.id,m.turn,s.seat,v_slot,true) on conflict do nothing;
          update public.bf_matches set version=version+1 where id=m.id;
        end if;
      end if;
    end loop;
    perform public.bf_resolve(m.id); processed:=processed+1;
  end loop;
  return jsonb_build_object('processed',processed);
end $$;

create or replace function public.bf_online_history()
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]') from (
   select r.id room_id,m.id match_id,r.mode,r.difficulty,m.created_at,m.completed_at,m.scores,w.xp,w.outcome
   from public.bf_rewards w join public.bf_matches m on m.id=w.match_id
   join public.bf_rooms r on r.id=m.room_id where w.user_id=auth.uid() order by m.created_at desc limit 50
 ) x
$$;

create or replace function public.bf_can_read_art(p_path text)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select auth.uid() is not null and (
   exists(select 1 from public.bf_seats s where s.avatar_url=p_path and public.bf_member(s.room_id))
   or exists(select 1 from public.bf_turns t join public.bf_matches m on m.id=t.match_id,
     lateral jsonb_array_elements(t.reveal->'cards') c
     where c->>'image_path'=p_path and public.bf_member(m.room_id))
 )
$$;

do $$ declare t text; f record; begin
  foreach t in array array['bf_rooms','bf_invites','bf_seats','bf_activity','bf_queue','bf_matches','bf_turns','bf_submissions','bf_rewards','bf_events','bf_worker_state'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from anon,authenticated',t);
  end loop;
  for f in select oid::regprocedure sig from pg_proc where pronamespace='public'::regnamespace and proname like 'bf_%' loop
    execute format('revoke all on function %s from public,anon,authenticated',f.sig);
  end loop;
end $$;
grant select on public.bf_rooms,public.bf_matches to authenticated;
drop policy if exists bf_rooms_member_read on public.bf_rooms;
create policy bf_rooms_member_read on public.bf_rooms for select to authenticated using(public.bf_member(id));
drop policy if exists bf_matches_member_read on public.bf_matches;
create policy bf_matches_member_read on public.bf_matches for select to authenticated using(public.bf_member(room_id));
grant execute on function public.bf_member(uuid),public.bf_can_read_art(text),
  public.bf_online_action(text,jsonb),public.bf_online_state(uuid),public.bf_online_history() to authenticated;
revoke all on function public.bf_worker_tick() from public,anon,authenticated;
grant execute on function public.bf_worker_tick() to service_role;
drop policy if exists bf_revealed_art_read on storage.objects;
create policy bf_revealed_art_read on storage.objects for select to authenticated
  using(bucket_id='card-art' and public.bf_can_read_art(name));
alter table public.bf_rooms replica identity full;
alter table public.bf_matches replica identity full;
do $$ begin
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='bf_rooms') then
    alter publication supabase_realtime add table public.bf_rooms;
  end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='bf_matches') then
    alter publication supabase_realtime add table public.bf_matches;
  end if;
end $$;
notify pgrst,'reload schema';
commit;
