begin;

alter table public.bf_beastdoku_puzzles
  drop constraint if exists bf_beastdoku_puzzles_board_check,
  drop constraint if exists bf_beastdoku_puzzles_difficulty_check,
  drop constraint if exists bf_beastdoku_puzzles_givens_check,
  drop constraint if exists bf_beastdoku_puzzles_solution_check;

alter table public.bf_beastdoku_puzzles
  add constraint bf_beastdoku_puzzles_difficulty_check
    check (difficulty in ('easiest', 'easy', 'normal')),
  add constraint bf_beastdoku_grid_shape_check check (
    (difficulty = 'easiest' and cardinality(givens) = 36 and cardinality(solution) = 36 and cardinality(board) = 36)
    or
    (difficulty in ('easy', 'normal') and cardinality(givens) = 81 and cardinality(solution) = 81 and cardinality(board) = 81)
  );

create or replace function public.bf_beastdoku_board_ok(b integer[], g integer[])
returns boolean
language plpgsql immutable set search_path=public,pg_temp as $$
declare i integer; size integer; max_digit integer;
begin
 size:=cardinality(b);
 if size not in (36,81) or cardinality(g) is distinct from size or
    array_lower(b,1) is distinct from 1 or array_lower(g,1) is distinct from 1 then return false;end if;
 max_digit:=case when size=36 then 6 else 9 end;
 for i in 1..size loop
  if b[i] is null or b[i]<0 or b[i]>max_digit or
     g[i] is null or g[i]<0 or g[i]>max_digit or
     (g[i]<>0 and b[i]<>g[i]) then return false;end if;
 end loop;
 return true;
end $$;

create or replace function public.bf_beastdoku_solved(b integer[])
returns boolean
language plpgsql immutable set search_path=public,pg_temp as $$
declare size integer;box_rows integer;box_cols integer;i integer;j integer;r integer;c integer;k integer;mask integer;
begin
 size:=cardinality(b);
 if size not in (36,81) or array_lower(b,1) is distinct from 1 then return false;end if;
 box_rows:=case when size=36 then 2 else 3 end;
 box_cols:=size/box_rows;
 for i in 1..size loop if b[i] is null or b[i]<1 or b[i]>size then return false;end if;end loop;
 for k in 0..2 loop
  for i in 0..size-1 loop
   mask:=0;
   for j in 0..size-1 loop
    if k=0 then r:=i;c:=j;
    elsif k=1 then r:=j;c:=i;
    else
     r:=(i/box_cols)*box_rows+j/box_cols;
     c:=mod(i,box_cols)*box_cols+mod(j,box_cols);
    end if;
    mask:=mask | (1 << (b[r*size+c+1]-1));
   end loop;
   if mask<>((1 << size)-1) then return false;end if;
  end loop;
 end loop;
 return true;
end $$;

create or replace function public.bf_beastdoku_state(p_user uuid,p_id uuid default null)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.bf_beastdoku_puzzles;s jsonb;
begin
 if not exists(select 1 from public.profiles where id=p_user) then raise exception 'Finish account setup before playing Beastdoku';end if;
 if p_id is null then
  select * into p from public.bf_beastdoku_puzzles
   where user_id=p_user and abandoned_at is null order by number desc limit 1;
 else
  select * into p from public.bf_beastdoku_puzzles where id=p_id and user_id=p_user;
 end if;
 select jsonb_build_object(
   'completed',count(*) filter(where completed_at is not null),
   'easiest_completed',count(*) filter(where completed_at is not null and difficulty='easiest'),
   'easy_completed',count(*) filter(where completed_at is not null and difficulty='easy'),
   'normal_completed',count(*) filter(where completed_at is not null and difficulty='normal')
 ) into s
 from public.bf_beastdoku_puzzles where user_id=p_user;
 return jsonb_build_object(
  'puzzle',case when p.id is null then null else jsonb_build_object(
   'id',p.id,'number',p.number,'difficulty',p.difficulty,'givens',p.givens,'board',p.board,
   'version',p.version,'completed_at',p.completed_at,'receipt',p.receipt,
   'hints_remaining',p.hints_remaining,'hinted_cells',p.hinted_cells) end,
  'stats',s,
  'rewards',jsonb_build_object(
   'easiest',jsonb_build_object('account_xp',100,'coins',50),
   'easy',jsonb_build_object('account_xp',200,'coins',100),
   'normal',jsonb_build_object('account_xp',400,'coins',200))
 );
end $$;

create or replace function public.bf_beastdoku_start(
 p_user uuid,p_request uuid,p_difficulty text,p_givens integer[],p_solution integer[],p_replace uuid default null
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.bf_beastdoku_puzzles;next_number integer;new_id uuid;expected_size integer;
begin
 if p_user is null or p_request is null or p_difficulty is null or p_difficulty not in ('easiest','easy','normal') then
  raise exception 'Invalid puzzle request';
 end if;
 expected_size:=case when p_difficulty='easiest' then 36 else 81 end;
 if cardinality(p_givens) is distinct from expected_size or cardinality(p_solution) is distinct from expected_size then
  raise exception 'Puzzle grid size does not match its difficulty';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
 select * into p from public.bf_beastdoku_puzzles where user_id=p_user and request_id=p_request;
 if p.id is not null then
  if p.difficulty<>p_difficulty then raise exception 'Conflict: This request already created a different difficulty';end if;
  return public.bf_beastdoku_state(p_user,p.id);
 end if;
 if not public.bf_beastdoku_solved(p_solution) or not public.bf_beastdoku_board_ok(p_solution,p_givens) then
  raise exception 'Invalid generated puzzle';
 end if;
 select * into p from public.bf_beastdoku_puzzles
  where user_id=p_user and completed_at is null and abandoned_at is null for update;
 if p.id is not null then
  if p_replace is null then return public.bf_beastdoku_state(p_user,p.id);end if;
  if p_replace<>p.id then raise exception 'Conflict: The current puzzle changed. Reload Beastdoku';end if;
  update public.bf_beastdoku_puzzles set abandoned_at=clock_timestamp() where id=p.id;
 elsif p_replace is not null and not exists(
  select 1 from public.bf_beastdoku_puzzles where id=p_replace and user_id=p_user and completed_at is not null
 ) then
  raise exception 'Conflict: The current puzzle changed. Reload Beastdoku';
 end if;
 select coalesce(max(number),0)+1 into next_number from public.bf_beastdoku_puzzles where user_id=p_user;
 insert into public.bf_beastdoku_puzzles(user_id,request_id,number,difficulty,givens,solution,board)
  values(p_user,p_request,next_number,p_difficulty,p_givens,p_solution,p_givens) returning id into new_id;
 return public.bf_beastdoku_state(p_user,new_id);
end $$;

create or replace function public.bf_beastdoku_save(p_user uuid,p_id uuid,p_version integer,p_board integer[])
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.bf_beastdoku_puzzles;
begin
 select * into p from public.bf_beastdoku_puzzles where id=p_id and user_id=p_user for update;
 if p.id is null then raise exception 'Puzzle not found';end if;
 if p.completed_at is not null or p.abandoned_at is not null or p.version is distinct from p_version then
  raise exception 'Conflict: Your puzzle changed in another session. Reload Beastdoku';
 end if;
 if not public.bf_beastdoku_board_ok(p_board,p.givens) then
  raise exception 'Enter digits from 1 to 6 or 1 to 9 without changing the starting clues';
 end if;
 if p.board is distinct from p_board then
  update public.bf_beastdoku_puzzles set board=p_board,version=version+1,hinted_cells='{}'::integer[] where id=p.id;
 end if;
 return public.bf_beastdoku_state(p_user,p.id);
end $$;

create or replace function public.bf_beastdoku_complete(p_user uuid,p_id uuid,p_version integer,p_board integer[])
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.bf_beastdoku_puzzles;xp integer;coins integer;old_level integer;new_level integer;new_total integer;reward_receipt jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
 select * into p from public.bf_beastdoku_puzzles where id=p_id and user_id=p_user for update;
 if p.id is null then raise exception 'Puzzle not found';end if;
 if p.completed_at is not null then return public.bf_beastdoku_state(p_user,p.id);end if;
 if p.abandoned_at is not null or p.version is distinct from p_version then
  raise exception 'Conflict: Your puzzle changed in another session. Reload Beastdoku';
 end if;
 if not public.bf_beastdoku_board_ok(p_board,p.givens) or
    not public.bf_beastdoku_solved(p_board) or p_board is distinct from p.solution then
  raise exception 'This puzzle is not solved yet. Check every row, column and box';
 end if;
 xp:=case p.difficulty when 'easiest' then 100 when 'easy' then 200 else 400 end;
 coins:=case p.difficulty when 'easiest' then 50 when 'easy' then 100 else 200 end;
 select level,total_xp+xp into old_level,new_total from public.profiles where id=p_user for update;
 new_level:=public.level_for_xp(new_total);
 update public.profiles set total_xp=new_total,level=new_level where id=p_user;
 perform public.bf_credit_coins(p_user,'beastdoku:'||p.id,'minigame',coins,
  jsonb_build_object('game','beastdoku','difficulty',p.difficulty,'account_xp',xp));
 reward_receipt:=jsonb_build_object('account_xp',xp,'coins',coins,'level_before',old_level,'level_after',new_level);
 update public.bf_beastdoku_puzzles set board=p_board,version=version+1,completed_at=clock_timestamp(),receipt=reward_receipt where id=p.id;
 return public.bf_beastdoku_state(p_user,p.id);
end $$;

create or replace function public.bf_minigame_records(p_user uuid)
returns jsonb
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
 select jsonb_build_object(
  'cleared',count(*),
  'easiest',count(*) filter(where difficulty='easiest'),
  'easy',count(*) filter(where difficulty='easy'),
  'normal',count(*) filter(where difficulty='normal')
 ) into d
 from public.bf_beastdoku_puzzles where user_id=p_user and completed_at is not null;
 return jsonb_build_object('youknow',y||jsonb_build_object('modes',ym),'blackjack',b,
  'chess',c||jsonb_build_object('modes',cm),'beastdoku',d);
end $$;

revoke all on function public.bf_beastdoku_board_ok(integer[],integer[]),
  public.bf_beastdoku_solved(integer[]),
  public.bf_beastdoku_state(uuid,uuid),
  public.bf_beastdoku_start(uuid,uuid,text,integer[],integer[],uuid),
  public.bf_beastdoku_save(uuid,uuid,integer,integer[]),
  public.bf_beastdoku_complete(uuid,uuid,integer,integer[])
  from public,anon,authenticated;
grant execute on function public.bf_beastdoku_state(uuid,uuid),
  public.bf_beastdoku_start(uuid,uuid,text,integer[],integer[],uuid),
  public.bf_beastdoku_save(uuid,uuid,integer,integer[]),
  public.bf_beastdoku_complete(uuid,uuid,integer,integer[])
  to service_role;
revoke all on function public.bf_minigame_records(uuid) from public,anon,authenticated;
grant execute on function public.bf_minigame_records(uuid) to service_role;

notify pgrst,'reload schema';
commit;
