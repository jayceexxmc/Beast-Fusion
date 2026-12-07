-- Solo, indefinitely replayable Sudoku. Only the authoritative API can mutate it.
begin;
create table public.bf_beastdoku_puzzles (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.profiles(id) on delete cascade,
 request_id uuid not null,
 number integer not null check(number>0),
 difficulty text not null check(difficulty in ('easy','normal')),
 givens integer[] not null check(cardinality(givens)=81),
 solution integer[] not null check(cardinality(solution)=81),
 board integer[] not null check(cardinality(board)=81),
 version integer not null default 1 check(version>0),
 created_at timestamptz not null default clock_timestamp(),
 completed_at timestamptz,
 abandoned_at timestamptz,
 receipt jsonb,
 unique(user_id,request_id), unique(user_id,number),
 check(not (completed_at is not null and abandoned_at is not null)),
 check((completed_at is null)=(receipt is null))
);
create unique index bf_beastdoku_one_active on public.bf_beastdoku_puzzles(user_id)
 where completed_at is null and abandoned_at is null;
create index bf_beastdoku_recent on public.bf_beastdoku_puzzles(user_id,number desc);
alter table public.bf_beastdoku_puzzles enable row level security;
revoke all on public.bf_beastdoku_puzzles from public,anon,authenticated;

create function public.bf_beastdoku_board_ok(b integer[],g integer[]) returns boolean
language plpgsql immutable set search_path=public,pg_temp as $$
declare i integer;
begin
 if cardinality(b) is distinct from 81 or cardinality(g) is distinct from 81 or
    array_lower(b,1) is distinct from 1 or array_lower(g,1) is distinct from 1 then return false;end if;
 for i in 1..81 loop
  if b[i] is null or b[i]<0 or b[i]>9 or g[i] is null or g[i]<0 or g[i]>9 or
     (g[i]<>0 and b[i]<>g[i]) then return false;end if;
 end loop;
 return true;
end $$;
create function public.bf_beastdoku_solved(b integer[]) returns boolean
language plpgsql immutable set search_path=public,pg_temp as $$
declare i integer;j integer;r integer;c integer;k integer;mask integer;
begin
 if cardinality(b) is distinct from 81 or array_lower(b,1) is distinct from 1 then return false;end if;
 for i in 1..81 loop if b[i] is null or b[i]<1 or b[i]>9 then return false;end if;end loop;
 for k in 0..2 loop
  for i in 0..8 loop
   mask:=0;
   for j in 0..8 loop
    if k=0 then r:=i;c:=j;
    elsif k=1 then r:=j;c:=i;
    else r:=(i/3)*3+j/3;c:=mod(i,3)*3+mod(j,3);end if;
    mask:=mask | (1 << (b[r*9+c+1]-1));
   end loop;
   if mask<>511 then return false;end if;
  end loop;
 end loop;
 return true;
end $$;
create function public.bf_beastdoku_state(p_user uuid,p_id uuid default null) returns jsonb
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
  'version',p.version,'completed_at',p.completed_at,'receipt',p.receipt) end,
  'stats',s,'rewards',jsonb_build_object('easy',jsonb_build_object('account_xp',50,'coins',25),
   'normal',jsonb_build_object('account_xp',100,'coins',50)));
end $$;
create function public.bf_beastdoku_start(p_user uuid,p_request uuid,p_difficulty text,p_givens integer[],p_solution integer[],p_replace uuid default null) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.bf_beastdoku_puzzles;next_number integer;new_id uuid;
begin
 if p_user is null or p_request is null or p_difficulty is null or p_difficulty not in ('easy','normal') then raise exception 'Invalid puzzle request';end if;
 perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
 select * into p from public.bf_beastdoku_puzzles where user_id=p_user and request_id=p_request;
 if p.id is not null then
  if p.difficulty<>p_difficulty then raise exception 'Conflict: This request already created a different difficulty';end if;
  return public.bf_beastdoku_state(p_user,p.id);
 end if;
 if not public.bf_beastdoku_solved(p_solution) or not public.bf_beastdoku_board_ok(p_solution,p_givens) then raise exception 'Invalid generated puzzle';end if;
 select * into p from public.bf_beastdoku_puzzles where user_id=p_user and completed_at is null and abandoned_at is null for update;
 if p.id is not null then
  if p_replace is null then return public.bf_beastdoku_state(p_user,p.id);end if;
  if p_replace<>p.id then raise exception 'Conflict: The current puzzle changed. Reload Beastdoku';end if;
  update public.bf_beastdoku_puzzles set abandoned_at=clock_timestamp() where id=p.id;
 elsif p_replace is not null and not exists(select 1 from public.bf_beastdoku_puzzles where id=p_replace and user_id=p_user and completed_at is not null) then
  raise exception 'Conflict: The current puzzle changed. Reload Beastdoku';
 end if;
 select coalesce(max(number),0)+1 into next_number from public.bf_beastdoku_puzzles where user_id=p_user;
 insert into public.bf_beastdoku_puzzles(user_id,request_id,number,difficulty,givens,solution,board)
 values(p_user,p_request,next_number,p_difficulty,p_givens,p_solution,p_givens) returning id into new_id;
 return public.bf_beastdoku_state(p_user,new_id);
end $$;
create function public.bf_beastdoku_save(p_user uuid,p_id uuid,p_version integer,p_board integer[]) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.bf_beastdoku_puzzles;
begin
 select * into p from public.bf_beastdoku_puzzles where id=p_id and user_id=p_user for update;
 if p.id is null then raise exception 'Puzzle not found';end if;
 if p.completed_at is not null or p.abandoned_at is not null or p.version is distinct from p_version then raise exception 'Conflict: Your puzzle changed in another session. Reload Beastdoku';end if;
 if not public.bf_beastdoku_board_ok(p_board,p.givens) then raise exception 'Enter digits 1–9 without changing the starting clues';end if;
 if p.board is distinct from p_board then update public.bf_beastdoku_puzzles set board=p_board,version=version+1 where id=p.id;end if;
 return public.bf_beastdoku_state(p_user,p.id);
end $$;
create function public.bf_beastdoku_complete(p_user uuid,p_id uuid,p_version integer,p_board integer[]) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.bf_beastdoku_puzzles;xp integer;coins integer;old_level integer;new_level integer;new_total integer;reward_receipt jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
 select * into p from public.bf_beastdoku_puzzles where id=p_id and user_id=p_user for update;
 if p.id is null then raise exception 'Puzzle not found';end if;
 if p.completed_at is not null then return public.bf_beastdoku_state(p_user,p.id);end if;
 if p.abandoned_at is not null or p.version is distinct from p_version then raise exception 'Conflict: Your puzzle changed in another session. Reload Beastdoku';end if;
 if not public.bf_beastdoku_board_ok(p_board,p.givens) or not public.bf_beastdoku_solved(p_board) or p_board is distinct from p.solution then raise exception 'This puzzle is not solved yet. Check every row, column and box';end if;
 xp:=case when p.difficulty='easy' then 50 else 100 end;
 coins:=case when p.difficulty='easy' then 25 else 50 end;
 select level,total_xp+xp into old_level,new_total from public.profiles where id=p_user for update;
 new_level:=public.level_for_xp(new_total);
 update public.profiles set total_xp=new_total,level=new_level where id=p_user;
 perform public.bf_credit_coins(p_user,'beastdoku:'||p.id,'minigame',coins,jsonb_build_object('game','beastdoku','difficulty',p.difficulty,'account_xp',xp));
 reward_receipt:=jsonb_build_object('account_xp',xp,'coins',coins,'level_before',old_level,'level_after',new_level);
 update public.bf_beastdoku_puzzles set board=p_board,version=version+1,completed_at=clock_timestamp(),receipt=reward_receipt where id=p.id;
 return public.bf_beastdoku_state(p_user,p.id);
end $$;
revoke all on function public.bf_beastdoku_board_ok(integer[],integer[]),public.bf_beastdoku_solved(integer[]),
 public.bf_beastdoku_state(uuid,uuid),public.bf_beastdoku_start(uuid,uuid,text,integer[],integer[],uuid),
 public.bf_beastdoku_save(uuid,uuid,integer,integer[]),public.bf_beastdoku_complete(uuid,uuid,integer,integer[])
 from public,anon,authenticated;
grant execute on function public.bf_beastdoku_state(uuid,uuid),public.bf_beastdoku_start(uuid,uuid,text,integer[],integer[],uuid),
 public.bf_beastdoku_save(uuid,uuid,integer,integer[]),public.bf_beastdoku_complete(uuid,uuid,integer,integer[]) to service_role;
notify pgrst,'reload schema';
commit;
