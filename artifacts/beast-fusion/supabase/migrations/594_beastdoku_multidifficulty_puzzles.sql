begin;

-- Keep one unfinished puzzle for each difficulty so changing modes never abandons the other two.
drop index if exists public.bf_beastdoku_one_active;
create unique index bf_beastdoku_one_active
  on public.bf_beastdoku_puzzles(user_id, difficulty)
  where completed_at is null and abandoned_at is null;
comment on index public.bf_beastdoku_one_active is
  'One active saved Beastdoku puzzle per player and difficulty.';

-- Old clients keep their original state call. New clients can explicitly resume a difficulty.
create or replace function public.bf_beastdoku_state_for_difficulty(
  p_user uuid, p_difficulty text
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare selected_id uuid;
begin
  if p_difficulty is null or p_difficulty not in ('easiest','easy','normal') then
    raise exception 'Invalid Beastdoku difficulty';
  end if;

  select p.id into selected_id
    from public.bf_beastdoku_puzzles p
   where p.user_id=p_user and p.difficulty=p_difficulty and p.abandoned_at is null
   order by p.number desc
   limit 1;

  -- A missing puzzle must not fall back to another mode's saved puzzle.
  return public.bf_beastdoku_state(
    p_user, coalesce(selected_id, '00000000-0000-0000-0000-000000000000'::uuid)
  );
end
$$;

-- Keep the existing start RPC for older clients while new clients start/replace one mode at a time.
create or replace function public.bf_beastdoku_start_for_difficulty(
  p_user uuid,
  p_request uuid,
  p_difficulty text,
  p_givens integer[],
  p_solution integer[],
  p_replace uuid default null
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  p public.bf_beastdoku_puzzles;
  next_number integer;
  new_id uuid;
  expected_size integer;
begin
  if p_user is null or p_request is null or p_difficulty is null
     or p_difficulty not in ('easiest','easy','normal') then
    raise exception 'Invalid puzzle request';
  end if;

  expected_size:=case when p_difficulty='easiest' then 36 else 81 end;
  if cardinality(p_givens) is distinct from expected_size
     or cardinality(p_solution) is distinct from expected_size then
    raise exception 'Puzzle grid size does not match its difficulty';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
  select * into p from public.bf_beastdoku_puzzles
   where user_id=p_user and request_id=p_request;
  if p.id is not null then
    if p.difficulty<>p_difficulty then
      raise exception 'Conflict: This request already created a different difficulty';
    end if;
    return public.bf_beastdoku_state(p_user,p.id);
  end if;

  if not public.bf_beastdoku_solved(p_solution)
     or not public.bf_beastdoku_board_ok(p_solution,p_givens) then
    raise exception 'Invalid generated puzzle';
  end if;

  select * into p from public.bf_beastdoku_puzzles
   where user_id=p_user and difficulty=p_difficulty
     and completed_at is null and abandoned_at is null
   order by number desc
   limit 1
   for update;

  if p.id is not null then
    if p_replace is null then
      return public.bf_beastdoku_state(p_user,p.id);
    end if;
    if p_replace<>p.id then
      raise exception 'Conflict: The current puzzle changed. Reload Beastdoku';
    end if;
    update public.bf_beastdoku_puzzles
       set abandoned_at=clock_timestamp()
     where id=p.id;
  elsif p_replace is not null and not exists(
    select 1 from public.bf_beastdoku_puzzles
     where id=p_replace and user_id=p_user and difficulty=p_difficulty
       and completed_at is not null
  ) then
    raise exception 'Conflict: The current puzzle changed. Reload Beastdoku';
  end if;

  select coalesce(max(number),0)+1 into next_number
    from public.bf_beastdoku_puzzles where user_id=p_user;

  insert into public.bf_beastdoku_puzzles(
    user_id,request_id,number,difficulty,givens,solution,board,hints_remaining
  )
  values(
    p_user,p_request,next_number,p_difficulty,p_givens,p_solution,p_givens,
    case when p_difficulty='normal' then 5 else 10 end
  )
  returning id into new_id;

  return public.bf_beastdoku_state(p_user,new_id);
end
$$;

revoke all on function public.bf_beastdoku_state_for_difficulty(uuid,text),
  public.bf_beastdoku_start_for_difficulty(uuid,uuid,text,integer[],integer[],uuid)
  from public,anon,authenticated;
grant execute on function public.bf_beastdoku_state_for_difficulty(uuid,text),
  public.bf_beastdoku_start_for_difficulty(uuid,uuid,text,integer[],integer[],uuid)
  to service_role;
notify pgrst,'reload schema';
commit;
