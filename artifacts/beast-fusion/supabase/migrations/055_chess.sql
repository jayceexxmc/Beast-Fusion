begin;
create table public.bf_chess_games(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.profiles(id) on delete cascade,
 request_id uuid not null,
 number integer not null check(number>0),
 difficulty text not null check(difficulty in ('normal','hard')),
 color text not null check(color in ('w','b')),
 position jsonb not null,
 version integer not null default 1 check(version>0),
 created_at timestamptz not null default clock_timestamp(),
 finished_at timestamptz,
 receipt jsonb,
 unique(user_id,request_id),unique(user_id,number),
 check(position->>'outcome' in ('playing','win','loss','draw','resigned')),
 check((finished_at is null)=(position->>'outcome'='playing')),
 check((finished_at is null)=(receipt is null))
);
create unique index bf_chess_one_active on public.bf_chess_games(user_id) where finished_at is null;
create table public.bf_chess_actions(
 game_id uuid not null references public.bf_chess_games(id) on delete cascade,
 request_id uuid not null,
 version integer not null,
 primary key(game_id,request_id)
);
alter table public.bf_chess_games enable row level security;
alter table public.bf_chess_actions enable row level security;
revoke all on public.bf_chess_games,public.bf_chess_actions from public,anon,authenticated;

create function public.bf_chess_state(p_user uuid,p_id uuid default null,p_request uuid default null) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare g public.bf_chess_games;stats jsonb;r jsonb;
begin
 if not exists(select 1 from public.profiles where id=p_user) then raise exception 'Finish account setup before playing Chess';end if;
 if p_id is null then select * into g from public.bf_chess_games where user_id=p_user order by number desc limit 1;
 else
  select * into g from public.bf_chess_games where id=p_id and user_id=p_user;
  if not found then raise exception 'This Chess game does not belong to you';end if;
 end if;
 select jsonb_build_object('completed',count(*) filter(where finished_at is not null),
  'wins',count(*) filter(where position->>'outcome'='win'),
  'losses',count(*) filter(where position->>'outcome'='loss'),
  'draws',count(*) filter(where position->>'outcome'='draw')) into stats
 from public.bf_chess_games where user_id=p_user;
 r:=jsonb_build_object(
  'normal',jsonb_build_object('win',jsonb_build_object('account_xp',100,'coins',50),'draw',jsonb_build_object('account_xp',50,'coins',25),
    'loss',jsonb_build_object('account_xp',25,'coins',5),'resigned',jsonb_build_object('account_xp',0,'coins',0)),
  'hard',jsonb_build_object('win',jsonb_build_object('account_xp',200,'coins',100),'draw',jsonb_build_object('account_xp',100,'coins',50),
    'loss',jsonb_build_object('account_xp',25,'coins',5),'resigned',jsonb_build_object('account_xp',0,'coins',0)));
 return jsonb_build_object('game',case when g.id is null then null else jsonb_build_object(
  'id',g.id,'number',g.number,'difficulty',g.difficulty,'color',g.color,'position',g.position,'version',g.version,
  'finished_at',g.finished_at,'receipt',g.receipt) end,
  'stats',stats,'rewards',r,'duplicate',g.id is not null and p_request is not null and
   exists(select 1 from public.bf_chess_actions where game_id=g.id and request_id=p_request));
end $$;

create function public.bf_chess_start(p_user uuid,p_request uuid,p_difficulty text,p_color text,p_position jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare g public.bf_chess_games;next_number integer;
begin
 perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
 if p_request is null or p_difficulty not in ('normal','hard') or p_color not in ('w','b') or
  p_position->>'outcome' is distinct from 'playing' or p_position->>'turn' is distinct from p_color then
   raise exception 'Invalid Chess game setup';end if;
 select * into g from public.bf_chess_games where user_id=p_user and request_id=p_request;
 if found then return public.bf_chess_state(p_user,g.id);end if;
 select * into g from public.bf_chess_games where user_id=p_user and finished_at is null;
 if found then return public.bf_chess_state(p_user,g.id);end if;
 if not exists(select 1 from public.profiles where id=p_user) then raise exception 'Finish account setup before playing Chess';end if;
 select coalesce(max(number),0)+1 into next_number from public.bf_chess_games where user_id=p_user;
 insert into public.bf_chess_games(user_id,request_id,number,difficulty,color,position)
 values(p_user,p_request,next_number,p_difficulty,p_color,p_position) returning * into g;
 return public.bf_chess_state(p_user,g.id);
end $$;

create function public.bf_chess_commit(p_user uuid,p_id uuid,p_request uuid,p_version integer,p_position jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare g public.bf_chess_games;new_outcome text;xp integer;coins integer;before_level integer;after_level integer;new_total integer;reward_receipt jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
 select * into g from public.bf_chess_games where id=p_id and user_id=p_user for update;
 if not found then raise exception 'This Chess game does not belong to you';end if;
 if exists(select 1 from public.bf_chess_actions where game_id=g.id and request_id=p_request) then
  return public.bf_chess_state(p_user,g.id,p_request);end if;
 if g.finished_at is not null then return public.bf_chess_state(p_user,g.id,p_request);end if;
 if p_request is null or p_version is distinct from g.version then raise exception 'Conflict: Your Chess game changed. Reconnect to restore it.';end if;
 new_outcome:=p_position->>'outcome';
 if new_outcome is null or new_outcome not in ('playing','win','loss','draw','resigned') or
  jsonb_typeof(p_position->'moves') is distinct from 'array' or
  p_position->>'fen' is null or (new_outcome='playing' and p_position->>'turn' is distinct from g.color) then
  raise exception 'Invalid authoritative Chess position';end if;
 -- Browser callers have no execute privilege. The authenticated backend supplies this engine-validated position.
 if new_outcome<>'playing' then
  xp:=case new_outcome when 'win' then case when g.difficulty='hard' then 200 else 100 end
    when 'draw' then case when g.difficulty='hard' then 100 else 50 end when 'loss' then 25 else 0 end;
  coins:=case new_outcome when 'win' then case when g.difficulty='hard' then 100 else 50 end
    when 'draw' then case when g.difficulty='hard' then 50 else 25 end when 'loss' then 5 else 0 end;
  select level,total_xp+xp into before_level,new_total from public.profiles where id=p_user for update;
  after_level:=public.level_for_xp(new_total);
  if xp>0 then update public.profiles set total_xp=new_total,level=after_level where id=p_user;end if;
  if coins>0 then perform public.bf_credit_coins(p_user,'chess:'||g.id,'minigame',coins,
    jsonb_build_object('game','chess','difficulty',g.difficulty,'outcome',new_outcome,'account_xp',xp));end if;
  reward_receipt:=jsonb_build_object('account_xp',xp,'coins',coins,'level_before',before_level,'level_after',after_level);
 end if;
 insert into public.bf_chess_actions(game_id,request_id,version) values(g.id,p_request,g.version+1);
 update public.bf_chess_games set position=p_position,version=version+1,
  finished_at=case when new_outcome<>'playing' then clock_timestamp() else null end,receipt=reward_receipt where id=g.id;
 return public.bf_chess_state(p_user,g.id,p_request);
end $$;
revoke all on function public.bf_chess_state(uuid,uuid,uuid),public.bf_chess_start(uuid,uuid,text,text,jsonb),
 public.bf_chess_commit(uuid,uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.bf_chess_state(uuid,uuid,uuid),public.bf_chess_start(uuid,uuid,text,text,jsonb),
 public.bf_chess_commit(uuid,uuid,uuid,integer,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
