begin;
alter table public.bf_chess_games drop constraint bf_chess_games_difficulty_check;
alter table public.bf_chess_games add constraint bf_chess_games_difficulty_check check(difficulty in('easy','normal','hard'));

create or replace function public.bf_chess_state(p_user uuid,p_id uuid default null,p_request uuid default null) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare g public.bf_chess_games;stats jsonb;r jsonb;tiers jsonb;
begin
 if not exists(select 1 from public.profiles where id=p_user) then raise exception 'Finish account setup before playing Chess';end if;
 if p_id is null then select * into g from public.bf_chess_games where user_id=p_user order by number desc limit 1;
 else
  select * into g from public.bf_chess_games where id=p_id and user_id=p_user;
  if not found then raise exception 'This Chess game does not belong to you';end if;
 end if;
 select jsonb_object_agg(d,counts) into tiers from(
  select d,jsonb_build_object('played',count(c.id),'wins',count(c.id) filter(where c.position->>'outcome'='win'),
   'losses',count(c.id) filter(where c.position->>'outcome'='loss'),'draws',count(c.id) filter(where c.position->>'outcome'='draw')) counts
  from unnest(array['easy','normal','hard']) d left join public.bf_chess_games c
    on c.user_id=p_user and c.finished_at is not null and c.difficulty=d group by d
 ) q;
 select jsonb_build_object('completed',count(*) filter(where finished_at is not null),
  'wins',count(*) filter(where position->>'outcome'='win'),
  'losses',count(*) filter(where position->>'outcome'='loss'),
  'draws',count(*) filter(where position->>'outcome'='draw'),'by_difficulty',tiers) into stats
 from public.bf_chess_games where user_id=p_user;
 r:=jsonb_build_object(
  'easy',jsonb_build_object('win',jsonb_build_object('account_xp',50,'coins',25),'draw',jsonb_build_object('account_xp',25,'coins',12),
    'loss',jsonb_build_object('account_xp',25,'coins',5),'resigned',jsonb_build_object('account_xp',0,'coins',0)),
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
-- Update only the inspected validation/payout expressions, preserving transaction and idempotency safeguards.
do $$
declare source text;updated text;
begin
 select pg_get_functiondef('public.bf_chess_start(uuid,uuid,text,text,jsonb)'::regprocedure) into source;
 updated:=replace(source,$n$p_difficulty not in ('normal','hard')$n$,$n$p_difficulty not in ('easy','normal','hard')$n$);
 if updated=source then raise exception 'Chess start definition differs; inspect before migrating';end if;
 execute updated;
 select pg_get_functiondef('public.bf_chess_commit(uuid,uuid,uuid,integer,jsonb)'::regprocedure) into source;
 updated:=replace(source,$n$case when g.difficulty='hard' then 200 else 100 end$n$,$n$case g.difficulty when 'hard' then 200 when 'normal' then 100 else 50 end$n$);
 updated:=replace(updated,$n$case when g.difficulty='hard' then 100 else 50 end$n$,$n$case g.difficulty when 'hard' then 100 when 'normal' then 50 else 25 end$n$);
 updated:=replace(updated,$n$case when g.difficulty='hard' then 50 else 25 end$n$,$n$case g.difficulty when 'hard' then 50 when 'normal' then 25 else 12 end$n$);
 if updated=source then raise exception 'Chess payout definition differs; inspect before migrating';end if;
 execute updated;
end $$;

create table public.bf_minigame_records(
 user_id uuid not null references public.profiles(id) on delete cascade,
 game text not null check(game in('youknow','blackjack')),
 mode text not null,
 match_id uuid not null,
 outcome text not null check(outcome in('win','loss','draw')),
 completed_at timestamptz not null default clock_timestamp(),
 primary key(user_id,game,match_id)
);
alter table public.bf_minigame_records enable row level security;
revoke all on public.bf_minigame_records from public,anon,authenticated;
create function public.bf_record_minigame_results() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.status<>'completed' or old.status='completed' or new.game not in('youknow','blackjack') then return new;end if;
 insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)
 select s.user_id,new.game,
  case when new.game='blackjack' then 'dealer' when new.mode='teams' then 'teams'
    when new.mode='royale' or (new.mode='solo' and new.capacity=4) then 'royale' else 'solo' end,
  new.id,result->>'outcome',clock_timestamp()
 from public.bf_mini_seats s cross join lateral jsonb_array_elements(new.state->'results') result
 where s.room_id=new.id and not s.is_bot and not s.forfeited and s.user_id is not null
  and (result->>'seat')::integer=s.seat and result->>'outcome' in('win','loss','draw')
 on conflict do nothing;
 return new;
end $$;
create trigger bf_mini_record_results after update of status on public.bf_mini_rooms
 for each row execute function public.bf_record_minigame_results();

-- Backfill trusted historical rewards first, then available completed-room results.
insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)
select xp.user_id,r.game,
 case when r.game='blackjack' then 'dealer' when r.mode='teams' then 'teams'
  when r.mode='royale' or (r.mode='solo' and r.capacity=4) then 'royale' else 'solo' end,
 r.id,xp.outcome,xp.created_at
from public.bf_mini_xp_rewards xp join public.bf_mini_rooms r on r.id=xp.room_id
 join public.profiles p on p.id=xp.user_id where r.game in('youknow','blackjack')
on conflict do nothing;
insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)
select s.user_id,r.game,
 case when r.game='blackjack' then 'dealer' when r.mode='teams' then 'teams'
  when r.mode='royale' or (r.mode='solo' and r.capacity=4) then 'royale' else 'solo' end,
 r.id,result->>'outcome',r.updated_at
from public.bf_mini_rooms r join public.bf_mini_seats s on s.room_id=r.id join public.profiles p on p.id=s.user_id
 cross join lateral jsonb_array_elements(r.state->'results') result
where r.status='completed' and r.game in('youknow','blackjack') and not s.is_bot and not s.forfeited
 and (result->>'seat')::integer=s.seat and result->>'outcome' in('win','loss','draw')
on conflict do nothing;
-- Coin receipts retain credited wins when an old table's membership was subsequently removed.
insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)
select e.user_id,e.details->>'game',
 case when e.details->>'game'='blackjack' then 'dealer' when r.mode='teams' then 'teams'
  when r.mode='royale' or (r.mode='solo' and r.capacity=4) then 'royale' else 'solo' end,
 (e.details->>'room_id')::uuid,e.details->>'outcome',e.created_at
from public.bf_coin_events e join public.profiles p on p.id=e.user_id
left join public.bf_mini_rooms r on r.id=case when e.details->>'room_id' ~* '^[a-f0-9-]{36}$' then (e.details->>'room_id')::uuid end
where e.details->>'game' in('youknow','blackjack') and e.details->>'outcome' in('win','loss','draw')
 and e.details->>'room_id' ~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
on conflict do nothing;

create function public.bf_minigame_records(p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare y jsonb;b jsonb;c jsonb;d jsonb;ym jsonb;cm jsonb;
begin
 if not exists(select 1 from public.profiles where id=p_user) then raise exception 'Finish account setup before viewing records';end if;
 select jsonb_build_object('played',count(*),'wins',count(*) filter(where outcome='win'),
  'losses',count(*) filter(where outcome='loss'),'draws',count(*) filter(where outcome='draw')) into y
 from public.bf_minigame_records where user_id=p_user and game='youknow';
 select jsonb_agg(jsonb_build_object('mode',mode,'played',played,'wins',wins,'losses',losses,'draws',draws) order by mode) into ym from(
  select m mode,count(r.match_id) played,count(r.match_id) filter(where r.outcome='win') wins,
   count(r.match_id) filter(where r.outcome='loss') losses,count(r.match_id) filter(where r.outcome='draw') draws
  from unnest(array['solo','teams','royale']) m left join public.bf_minigame_records r
   on r.user_id=p_user and r.game='youknow' and r.mode=m group by m
 ) q;
 select jsonb_build_object('played',count(*),'wins',count(*) filter(where outcome='win'),
  'losses',count(*) filter(where outcome='loss'),'draws',count(*) filter(where outcome='draw')) into b
 from public.bf_minigame_records where user_id=p_user and game='blackjack';
 select jsonb_build_object('played',count(*),'wins',count(*) filter(where position->>'outcome'='win'),
  'losses',count(*) filter(where position->>'outcome'='loss'),'draws',count(*) filter(where position->>'outcome'='draw')) into c
 from public.bf_chess_games where user_id=p_user and finished_at is not null;
 select jsonb_agg(jsonb_build_object('mode',mode,'played',played,'wins',wins,'losses',losses,'draws',draws) order by mode) into cm from(
  select m mode,count(g.id) played,count(g.id) filter(where g.position->>'outcome'='win') wins,
   count(g.id) filter(where g.position->>'outcome'='loss') losses,count(g.id) filter(where g.position->>'outcome'='draw') draws
  from unnest(array['easy','normal','hard']) m left join public.bf_chess_games g
   on g.user_id=p_user and g.finished_at is not null and g.difficulty=m group by m
 ) q;
 select jsonb_build_object('cleared',count(*),'easy',count(*) filter(where difficulty='easy'),
  'normal',count(*) filter(where difficulty='normal')) into d from public.bf_beastdoku_puzzles where user_id=p_user and completed_at is not null;
 return jsonb_build_object('youknow',y||jsonb_build_object('modes',ym),'blackjack',b,
  'chess',c||jsonb_build_object('modes',cm),'beastdoku',d);
end $$;
revoke all on function public.bf_minigame_records(uuid),public.bf_record_minigame_results() from public,anon,authenticated;
grant execute on function public.bf_minigame_records(uuid) to service_role;
notify pgrst,'reload schema';
commit;
