begin;

alter table public.bf_beastdoku_puzzles
  add column if not exists checked_cells integer[] not null default '{}'::integer[];

-- Hard maps to the stored "normal" difficulty. Carry existing active puzzles
-- forward with the same number of checks already spent, capped at five total.
update public.bf_beastdoku_puzzles
set hints_remaining = greatest(0, hints_remaining - 5)
where difficulty = 'normal'
  and completed_at is null
  and abandoned_at is null
  and hints_remaining > 5;

do $migration$
declare
  start_definition text;
  state_definition text;
  save_definition text;
  hint_definition text;
  old_fragment text;
  new_fragment text;
begin
  select pg_get_functiondef('public.bf_beastdoku_start(uuid,uuid,text,integer[],integer[],uuid)'::regprocedure)
    into start_definition;
  select pg_get_functiondef('public.bf_beastdoku_state(uuid,uuid)'::regprocedure)
    into state_definition;
  select pg_get_functiondef('public.bf_beastdoku_save(uuid,uuid,integer,integer[])'::regprocedure)
    into save_definition;
  select pg_get_functiondef('public.bf_beastdoku_hint(uuid,uuid,uuid)'::regprocedure)
    into hint_definition;

  old_fragment := $old$insert into public.bf_beastdoku_puzzles(user_id,request_id,number,difficulty,givens,solution,board)
  values(p_user,p_request,next_number,p_difficulty,p_givens,p_solution,p_givens) returning id into new_id;$old$;
  new_fragment := $new$insert into public.bf_beastdoku_puzzles(user_id,request_id,number,difficulty,givens,solution,board,hints_remaining)
  values(p_user,p_request,next_number,p_difficulty,p_givens,p_solution,p_givens,
   case when p_difficulty='normal' then 5 else 10 end) returning id into new_id;$new$;
  if position(old_fragment in start_definition) > 0 then
    start_definition := replace(start_definition, old_fragment, new_fragment);
  elsif position(new_fragment in start_definition) = 0 then
    raise exception 'Unexpected Beastdoku start definition; inspect it before setting the Hard hint cap';
  end if;

  old_fragment := $old$'hints_remaining',p.hints_remaining,'hinted_cells',p.hinted_cells$old$;
  new_fragment := $new$'hints_remaining',p.hints_remaining,'hinted_cells',p.hinted_cells,'checked_cells',p.checked_cells$new$;
  if position(old_fragment in state_definition) > 0 then
    state_definition := replace(state_definition, old_fragment, new_fragment);
  elsif position(new_fragment in state_definition) = 0 then
    raise exception 'Unexpected Beastdoku state definition; inspect it before adding checked cells';
  end if;

  old_fragment := $old$set board=p_board,version=version+1,hinted_cells='{}'::integer[] where id=p.id;$old$;
  new_fragment := $new$set board=p_board,version=version+1,hinted_cells='{}'::integer[],checked_cells='{}'::integer[] where id=p.id;$new$;
  if position(old_fragment in save_definition) > 0 then
    save_definition := replace(save_definition, old_fragment, new_fragment);
  elsif position(new_fragment in save_definition) = 0 then
    raise exception 'Unexpected Beastdoku save definition; inspect it before clearing check highlights';
  end if;

  old_fragment := $old$wrong_cells integer[];$old$;
  new_fragment := $new$wrong_cells integer[]; v_checked_cells integer[];$new$;
  if position(old_fragment in hint_definition) > 0 then
    hint_definition := replace(hint_definition, old_fragment, new_fragment);
  elsif position(new_fragment in hint_definition) = 0 then
    raise exception 'Unexpected Beastdoku hint variables; inspect the function before adding checked cells';
  end if;

  old_fragment := $old$select coalesce(array_agg(i-1 order by i),'{}'::integer[]) into wrong_cells
   from generate_subscripts(p.board,1) as cells(i)
   where p.board[i]<>0 and p.board[i] is distinct from p.solution[i];$old$;
  new_fragment := $new$select
    coalesce(array_agg(i-1 order by i) filter (where p.board[i]<>0),'{}'::integer[]),
    coalesce(array_agg(i-1 order by i) filter (where p.board[i]<>0 and p.board[i] is distinct from p.solution[i]),'{}'::integer[])
   into v_checked_cells,wrong_cells
   from generate_subscripts(p.board,1) as cells(i);$new$;
  if position(old_fragment in hint_definition) > 0 then
    hint_definition := replace(hint_definition, old_fragment, new_fragment);
  elsif position(new_fragment in hint_definition) = 0 then
    raise exception 'Unexpected Beastdoku hint query; inspect it before adding answer checks';
  end if;

  old_fragment := $old$set hints_remaining=hints_remaining-1,hinted_cells=wrong_cells$old$;
  new_fragment := $new$set hints_remaining=hints_remaining-1,hinted_cells=wrong_cells,checked_cells=v_checked_cells$new$;
  if position(old_fragment in hint_definition) > 0 then
    hint_definition := replace(hint_definition, old_fragment, new_fragment);
  elsif position(new_fragment in hint_definition) = 0 then
    raise exception 'Unexpected Beastdoku hint update; inspect it before adding answer checks';
  end if;

  execute start_definition;
  execute state_definition;
  execute save_definition;
  execute hint_definition;
end;
$migration$;

notify pgrst, 'reload schema';
commit;
