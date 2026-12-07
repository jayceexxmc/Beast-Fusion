begin;

alter table public.bf_beastdoku_puzzles
  add column if not exists hints_remaining integer not null default 10
    check (hints_remaining between 0 and 10),
  add column if not exists hinted_cells integer[] not null default '{}'::integer[];

create table if not exists public.bf_beastdoku_hint_requests (
  user_id uuid not null references public.profiles(id) on delete cascade,
  puzzle_id uuid not null references public.bf_beastdoku_puzzles(id) on delete cascade,
  request_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key(user_id, request_id)
);
alter table public.bf_beastdoku_hint_requests enable row level security;
revoke all on public.bf_beastdoku_hint_requests from public, anon, authenticated;

create or replace function public.bf_beastdoku_state(p_user uuid,p_id uuid default null) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.bf_beastdoku_puzzles;s jsonb;
begin
 if not exists(select 1 from public.profiles where id=p_user) then raise exception 'Finish account setup before playing Beastdoku';end if;
 if p_id is null then select * into p from public.bf_beastdoku_puzzles where user_id=p_user and abandoned_at is null order by number desc limit 1;
 else select * into p from public.bf_beastdoku_puzzles where id=p_id and user_id=p_user;end if;
 select jsonb_build_object('completed',count(*) filter(where completed_at is not null),
   'easy_completed',count(*) filter(where completed_at is not null and difficulty='easy'),
   'normal_completed',count(*) filter(where completed_at is not null and difficulty='normal')) into s
 from public.bf_beastdoku_puzzles where user_id=p_user;
 return jsonb_build_object('puzzle',case when p.id is null then null else jsonb_build_object(
  'id',p.id,'number',p.number,'difficulty',p.difficulty,'givens',p.givens,'board',p.board,
  'version',p.version,'completed_at',p.completed_at,'receipt',p.receipt,
  'hints_remaining',p.hints_remaining,'hinted_cells',p.hinted_cells) end,
  'stats',s,'rewards',jsonb_build_object('easy',jsonb_build_object('account_xp',200,'coins',100),
   'normal',jsonb_build_object('account_xp',400,'coins',200)));
end $$;

create or replace function public.bf_beastdoku_save(p_user uuid,p_id uuid,p_version integer,p_board integer[]) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.bf_beastdoku_puzzles;
begin
 select * into p from public.bf_beastdoku_puzzles where id=p_id and user_id=p_user for update;
 if p.id is null then raise exception 'Puzzle not found';end if;
 if p.completed_at is not null or p.abandoned_at is not null or p.version is distinct from p_version then raise exception 'Conflict: Your puzzle changed in another session. Reload Beastdoku';end if;
 if not public.bf_beastdoku_board_ok(p_board,p.givens) then raise exception 'Enter digits 1–9 without changing the starting clues';end if;
 if p.board is distinct from p_board then
  update public.bf_beastdoku_puzzles set board=p_board,version=version+1,hinted_cells='{}'::integer[] where id=p.id;
 end if;
 return public.bf_beastdoku_state(p_user,p.id);
end $$;

create function public.bf_beastdoku_hint(p_user uuid,p_id uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.bf_beastdoku_puzzles; prior_puzzle uuid; wrong_cells integer[];
begin
 if p_user is null or p_id is null or p_request is null then raise exception 'Invalid hint request';end if;
 perform pg_advisory_xact_lock(hashtextextended('beastdoku-hint:'||p_user::text||':'||p_request::text,0));
 select * into p from public.bf_beastdoku_puzzles where id=p_id and user_id=p_user for update;
 if p.id is null then raise exception 'Puzzle not found';end if;
 select puzzle_id into prior_puzzle from public.bf_beastdoku_hint_requests
  where user_id=p_user and request_id=p_request;
 if found then
  if prior_puzzle<>p_id then raise exception 'Hint request was already used for another puzzle';end if;
  return public.bf_beastdoku_state(p_user,p.id);
 end if;
 if p.completed_at is not null or p.abandoned_at is not null then raise exception 'This puzzle is no longer active';end if;
 if p.hints_remaining>0 then
  select coalesce(array_agg(i-1 order by i),'{}'::integer[]) into wrong_cells
   from generate_subscripts(p.board,1) as cells(i)
   where p.board[i]<>0 and p.board[i] is distinct from p.solution[i];
  update public.bf_beastdoku_puzzles
   set hints_remaining=hints_remaining-1,hinted_cells=wrong_cells
   where id=p.id;
 end if;
 insert into public.bf_beastdoku_hint_requests(user_id,puzzle_id,request_id)
  values(p_user,p.id,p_request);
 return public.bf_beastdoku_state(p_user,p.id);
end $$;

create or replace function public.bf_beastdoku_complete(p_user uuid,p_id uuid,p_version integer,p_board integer[]) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.bf_beastdoku_puzzles;xp integer;coins integer;old_level integer;new_level integer;new_total integer;reward_receipt jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
 select * into p from public.bf_beastdoku_puzzles where id=p_id and user_id=p_user for update;
 if p.id is null then raise exception 'Puzzle not found';end if;
 if p.completed_at is not null then return public.bf_beastdoku_state(p_user,p.id);end if;
 if p.abandoned_at is not null or p.version is distinct from p_version then raise exception 'Conflict: Your puzzle changed in another session. Reload Beastdoku';end if;
 if not public.bf_beastdoku_board_ok(p_board,p.givens) or not public.bf_beastdoku_solved(p_board) or p_board is distinct from p.solution then raise exception 'This puzzle is not solved yet. Check every row, column and box';end if;
 xp:=case when p.difficulty='easy' then 200 else 400 end;
 coins:=case when p.difficulty='easy' then 100 else 200 end;
 select level,total_xp+xp into old_level,new_total from public.profiles where id=p_user for update;
 new_level:=public.level_for_xp(new_total);
 update public.profiles set total_xp=new_total,level=new_level where id=p_user;
 perform public.bf_credit_coins(p_user,'beastdoku:'||p.id,'minigame',coins,jsonb_build_object('game','beastdoku','difficulty',p.difficulty,'account_xp',xp));
 reward_receipt:=jsonb_build_object('account_xp',xp,'coins',coins,'level_before',old_level,'level_after',new_level);
 update public.bf_beastdoku_puzzles set board=p_board,version=version+1,completed_at=clock_timestamp(),receipt=reward_receipt where id=p.id;
 return public.bf_beastdoku_state(p_user,p.id);
end $$;

revoke all on function public.bf_beastdoku_state(uuid,uuid),
 public.bf_beastdoku_save(uuid,uuid,integer,integer[]),
 public.bf_beastdoku_hint(uuid,uuid,uuid),
 public.bf_beastdoku_complete(uuid,uuid,integer,integer[])
 from public,anon,authenticated;
grant execute on function public.bf_beastdoku_state(uuid,uuid),
 public.bf_beastdoku_save(uuid,uuid,integer,integer[]),
 public.bf_beastdoku_hint(uuid,uuid,uuid),
 public.bf_beastdoku_complete(uuid,uuid,integer,integer[])
 to service_role;

notify pgrst,'reload schema';
commit;
