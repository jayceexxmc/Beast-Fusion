begin;
create table public.bf_checkers_games(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles(id) on delete cascade,
 request_id uuid not null,number integer not null check(number>0),
 difficulty text not null check(difficulty in('easy','normal','hard')),color text not null check(color in('r','b')),
 position jsonb not null,version integer not null default 1 check(version>0),
 created_at timestamptz not null default clock_timestamp(),finished_at timestamptz,receipt jsonb,
 unique(user_id,request_id),unique(user_id,number),
 check(position->>'outcome' in('playing','win','loss','draw','resigned')),
 check(jsonb_typeof(position->'board')='array' and jsonb_array_length(position->'board')=64),
 check((finished_at is null)=(position->>'outcome'='playing')),check((finished_at is null)=(receipt is null))
);
create unique index bf_checkers_one_active on public.bf_checkers_games(user_id) where finished_at is null;
create table public.bf_checkers_actions(
 game_id uuid not null references public.bf_checkers_games(id) on delete cascade,request_id uuid not null,
 version integer not null,primary key(game_id,request_id)
);
alter table public.bf_checkers_games enable row level security;
alter table public.bf_checkers_actions enable row level security;
revoke all on public.bf_checkers_games,public.bf_checkers_actions from public,anon,authenticated;

create function public.bf_checkers_state(p_user uuid,p_id uuid default null,p_request uuid default null) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare g public.bf_checkers_games;stats jsonb;modes jsonb;r jsonb:='{}';difficulty_key text;xp integer;coins integer;
begin
 if not exists(select 1 from public.profiles where id=p_user) then raise exception 'Finish account setup before playing Checkers';end if;
 if p_id is null then select * into g from public.bf_checkers_games where user_id=p_user order by number desc limit 1;
 else select * into g from public.bf_checkers_games where id=p_id and user_id=p_user;
  if not found then raise exception 'This Checkers game does not belong to you';end if;
 end if;
 select jsonb_build_object('played',count(*) filter(where finished_at is not null),
 'wins',count(*) filter(where position->>'outcome'='win'),'losses',count(*) filter(where position->>'outcome'='loss'),
 'draws',count(*) filter(where position->>'outcome'='draw')) into stats from public.bf_checkers_games where user_id=p_user;
 select jsonb_agg(x order by sort) into modes from (
  select case d when 'easy' then 1 when 'normal' then 2 else 3 end sort,jsonb_build_object('mode',d,
   'played',count(c.id) filter(where c.finished_at is not null),'wins',count(c.id) filter(where c.position->>'outcome'='win'),
   'losses',count(c.id) filter(where c.position->>'outcome'='loss'),'draws',count(c.id) filter(where c.position->>'outcome'='draw')) x
  from unnest(array['easy','normal','hard']) d left join public.bf_checkers_games c on c.user_id=p_user and c.difficulty=d group by d
 ) a;
 stats:=stats||jsonb_build_object('modes',modes);
 foreach difficulty_key in array array['easy','normal','hard'] loop
  xp:=case difficulty_key when 'easy' then 50 when 'normal' then 100 else 200 end;coins:=xp/2;
  r:=r||jsonb_build_object(difficulty_key,jsonb_build_object('win',jsonb_build_object('account_xp',xp,'coins',coins),
   'draw',jsonb_build_object('account_xp',xp/2,'coins',coins/2),'loss',jsonb_build_object('account_xp',25,'coins',5),
   'resigned',jsonb_build_object('account_xp',0,'coins',0)));
 end loop;
 return jsonb_build_object('game',case when g.id is null then null else jsonb_build_object(
  'id',g.id,'number',g.number,'difficulty',g.difficulty,'color',g.color,'position',g.position,'version',g.version,
  'finished_at',g.finished_at,'receipt',g.receipt) end,'stats',stats,'rewards',r,
  'duplicate',g.id is not null and p_request is not null and exists(select 1 from public.bf_checkers_actions where game_id=g.id and request_id=p_request));
end $$;
create function public.bf_checkers_start(p_user uuid,p_request uuid,p_difficulty text,p_color text,p_position jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare g public.bf_checkers_games;n integer;
begin
 perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
 if p_request is null or p_difficulty not in('easy','normal','hard') or p_color not in('r','b') or
  p_position->>'outcome' is distinct from 'playing' or p_position->>'turn' is distinct from p_color then raise exception 'Invalid Checkers setup';end if;
 select * into g from public.bf_checkers_games where user_id=p_user and request_id=p_request;
 if found then return public.bf_checkers_state(p_user,g.id);end if;
 select * into g from public.bf_checkers_games where user_id=p_user and finished_at is null;
 if found then return public.bf_checkers_state(p_user,g.id);end if;
 select coalesce(max(number),0)+1 into n from public.bf_checkers_games where user_id=p_user;
 insert into public.bf_checkers_games(user_id,request_id,number,difficulty,color,position)
 values(p_user,p_request,n,p_difficulty,p_color,p_position) returning * into g;
 return public.bf_checkers_state(p_user,g.id);
end $$;
create function public.bf_checkers_commit(p_user uuid,p_id uuid,p_request uuid,p_version integer,p_position jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare g public.bf_checkers_games;o text;xp integer;coins integer;before_level integer;after_level integer;total integer;reward_receipt jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
 select * into g from public.bf_checkers_games where id=p_id and user_id=p_user for update;
 if not found then raise exception 'This Checkers game does not belong to you';end if;
 if exists(select 1 from public.bf_checkers_actions where game_id=g.id and request_id=p_request) or g.finished_at is not null then
  return public.bf_checkers_state(p_user,g.id,p_request);end if;
 if p_request is null or p_version is distinct from g.version then raise exception 'Conflict: Your Checkers game changed. Reconnect to restore it.';end if;
 o:=p_position->>'outcome';
 if o is null or o not in('playing','win','loss','draw','resigned') or jsonb_typeof(p_position->'board') is distinct from 'array' or
  jsonb_array_length(p_position->'board')<>64 or jsonb_typeof(p_position->'moves') is distinct from 'array' or
  (o='playing' and p_position->>'turn' is distinct from g.color) then raise exception 'Invalid authoritative Checkers position';end if;
 if o<>'playing' then
  xp:=case o when 'win' then case g.difficulty when 'easy' then 50 when 'normal' then 100 else 200 end
   when 'draw' then case g.difficulty when 'easy' then 25 when 'normal' then 50 else 100 end when 'loss' then 25 else 0 end;
  coins:=case o when 'win' then xp/2 when 'draw' then xp/2 when 'loss' then 5 else 0 end;
  select level,total_xp+xp into before_level,total from public.profiles where id=p_user for update;
  after_level:=public.level_for_xp(total);
  if xp>0 then update public.profiles set total_xp=total,level=after_level where id=p_user;end if;
  if coins>0 then perform public.bf_credit_coins(p_user,'checkers:'||g.id,'minigame',coins,jsonb_build_object('game','checkers','difficulty',g.difficulty,'outcome',o,'account_xp',xp));end if;
  reward_receipt:=jsonb_build_object('account_xp',xp,'coins',coins,'level_before',before_level,'level_after',after_level);
 end if;
 insert into public.bf_checkers_actions(game_id,request_id,version) values(g.id,p_request,g.version+1);
 update public.bf_checkers_games set position=p_position,version=version+1,
 finished_at=case when o<>'playing' then clock_timestamp() else null end,receipt=reward_receipt where id=g.id;
 return public.bf_checkers_state(p_user,g.id,p_request);
end $$;
-- Only the authenticated authoritative backend can write game states or rewards.
revoke all on function public.bf_checkers_state(uuid,uuid,uuid),public.bf_checkers_start(uuid,uuid,text,text,jsonb),
 public.bf_checkers_commit(uuid,uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.bf_checkers_state(uuid,uuid,uuid),public.bf_checkers_start(uuid,uuid,text,text,jsonb),
 public.bf_checkers_commit(uuid,uuid,uuid,integer,jsonb) to service_role;
alter table public.bf_completion_card_drops drop constraint bf_completion_card_drops_source_check;
alter table public.bf_completion_card_drops add constraint bf_completion_card_drops_source_check
 check(source in('solo','online','youknow','blackjack','chess','beastdoku','raid','checkers'));
create function public.bf_checkers_completion_drop() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if old.finished_at is null and new.finished_at is not null and new.position->>'outcome' in('win','loss','draw') then
  perform public.bf_record_completion_drop(new.user_id,'checkers',new.id);
 end if;return new;
end $$;
revoke all on function public.bf_checkers_completion_drop() from public,anon,authenticated;
create trigger bf_checkers_completion_drop after update of finished_at on public.bf_checkers_games for each row execute function public.bf_checkers_completion_drop();
-- Keep existing odds, adding Checkers to the participation-bonus disclosure.
alter function public.bf_reward_odds() rename to bf_reward_odds_pre_checkers;
revoke all on function public.bf_reward_odds_pre_checkers() from public,anon,authenticated;
create function public.bf_reward_odds() returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare r jsonb;
begin
 r:=public.bf_reward_odds_pre_checkers();
 return jsonb_set(r,'{completion_card,note}',to_jsonb(coalesce(r#>>'{completion_card,note}','')||' Completed Checkers wins, losses and draws also qualify; resignations do not.'));
end $$;
revoke all on function public.bf_reward_odds() from public,anon;
grant execute on function public.bf_reward_odds() to authenticated;
notify pgrst,'reload schema';
commit;
