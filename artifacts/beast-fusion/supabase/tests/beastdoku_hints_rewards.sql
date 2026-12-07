\set ON_ERROR_STOP on
\if :{?allow_rollback_test}
\else
\echo 'Refusing to run without -v allow_rollback_test=on; this script creates fixtures inside a transaction and rolls them back.'
\quit 3
\endif
begin;
do $$
declare
 u uuid:=gen_random_uuid();
 req uuid:=gen_random_uuid();
 hint_req uuid:=gen_random_uuid();
 puzzle_id uuid;
 solution integer[];
 givens integer[];
 board integer[];
 small_solution integer[];
 small_givens integer[];
 state jsonb;
 version integer;
 small_puzzle_id uuid;
 i integer;
 base_xp integer;
 base_balance integer;
 base_level integer;
begin
 insert into auth.users(id,email,raw_user_meta_data)
 values(u,'beastdoku-'||u||'@game.test',jsonb_build_object('username','BeastdokuTest'));
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.initialize_profile();
 select total_xp,level into base_xp,base_level from public.profiles where id=u;
 select coalesce((select balance from public.bf_wallets where user_id=u),0) into base_balance;

 select array_agg(((r*3+r/3+c)%9)+1 order by r,c)
  into solution from generate_series(0,8) r cross join generate_series(0,8) c;
 select array_agg(case when n in(1,2,28) then 0 else solution[n] end order by n)
  into givens from generate_series(1,81) n;

 state:=public.bf_beastdoku_start(u,req,'easy',givens,solution);
 puzzle_id:=(state->'puzzle'->>'id')::uuid;
  assert state->'rewards'->'easy'->>'account_xp'='800';
  assert state->'rewards'->'easy'->>'coins'='400';
  assert state->'rewards'->'normal'->>'account_xp'='1600';
  assert state->'rewards'->'normal'->>'coins'='800';
 assert state->'puzzle'->>'hints_remaining'='10';
 assert not (state->'puzzle' ? 'solution');

 board:=givens;
 board[1]:=solution[2];
 state:=public.bf_beastdoku_save(u,puzzle_id,1,board);
 assert (state->'puzzle'->>'version')::integer=2;
 state:=public.bf_beastdoku_hint(u,puzzle_id,hint_req);
 assert state->'puzzle'->>'hints_remaining'='9';
 assert state->'puzzle'->'hinted_cells'='[0]'::jsonb;
  assert jsonb_array_length(state->'puzzle'->'checked_cells')=79;
  assert (state->'puzzle'->'checked_cells') @> '[3]'::jsonb;
  assert (state->'puzzle'->'checked_cells') @> '[0]'::jsonb;
 assert not (state->'puzzle' ? 'solution');
 -- A retry with the same request ID returns the same state without spending again.
 state:=public.bf_beastdoku_hint(u,puzzle_id,hint_req);
 assert state->'puzzle'->>'hints_remaining'='9';

 board[1]:=solution[1];
 state:=public.bf_beastdoku_save(u,puzzle_id,2,board);
 assert state->'puzzle'->'hinted_cells'='[]'::jsonb;
  assert state->'puzzle'->'checked_cells'='[]'::jsonb;
 version:=(state->'puzzle'->>'version')::integer;
 for i in 1..9 loop
  state:=public.bf_beastdoku_hint(u,puzzle_id,gen_random_uuid());
 end loop;
 assert state->'puzzle'->>'hints_remaining'='0';
 state:=public.bf_beastdoku_hint(u,puzzle_id,gen_random_uuid());
 assert state->'puzzle'->>'hints_remaining'='0';

 state:=public.bf_beastdoku_complete(u,puzzle_id,version,solution);
  assert state->'puzzle'->'receipt'->>'account_xp'='800';
  assert state->'puzzle'->'receipt'->>'coins'='400';
  assert (select total_xp=base_xp+800 from public.profiles where id=u);
  assert (select balance=base_balance+400+100*((state->'puzzle'->'receipt'->>'level_after')::integer-(state->'puzzle'->'receipt'->>'level_before')::integer) from public.bf_wallets where user_id=u);
 -- Repeating the completion cannot pay a second time.
 state:=public.bf_beastdoku_complete(u,puzzle_id,version,solution);
  assert (select total_xp=base_xp+800 from public.profiles where id=u);
  assert (select balance=base_balance+400+100*((state->'puzzle'->'receipt'->>'level_after')::integer-(state->'puzzle'->'receipt'->>'level_before')::integer) from public.bf_wallets where user_id=u);

 state:=public.bf_beastdoku_start(u,gen_random_uuid(),'normal',givens,solution);
 puzzle_id:=(state->'puzzle'->>'id')::uuid;
  assert state->'puzzle'->>'hints_remaining'='5';
  for i in 1..5 loop
   state:=public.bf_beastdoku_hint(u,puzzle_id,gen_random_uuid());
  end loop;
  assert state->'puzzle'->>'hints_remaining'='0';
 version:=(state->'puzzle'->>'version')::integer;
 state:=public.bf_beastdoku_complete(u,puzzle_id,version,solution);
  assert state->'puzzle'->'receipt'->>'account_xp'='1600';
  assert state->'puzzle'->'receipt'->>'coins'='800';
  assert (select total_xp=base_xp+2400 from public.profiles where id=u);
  assert (select balance=base_balance+1200+100*((select level from public.profiles where id=u)-base_level) from public.bf_wallets where user_id=u);

  select array_agg(((mod(r,2)*3+r/2+c)%6)+1 order by r,c)
   into small_solution from generate_series(0,5) r cross join generate_series(0,5) c;
  select array_agg(case when n in(1,7,15,36) then 0 else small_solution[n] end order by n)
   into small_givens from generate_series(1,36) n;
  state:=public.bf_beastdoku_start(u,gen_random_uuid(),'easiest',small_givens,small_solution);
  small_puzzle_id:=(state->'puzzle'->>'id')::uuid;
   assert state->'rewards'->'easiest'->>'account_xp'='400';
   assert state->'rewards'->'easiest'->>'coins'='200';
  assert state->'stats'->>'easiest_completed'='0';
  assert cardinality((select p.givens from public.bf_beastdoku_puzzles p where p.id=small_puzzle_id))=36;
  version:=(state->'puzzle'->>'version')::integer;
  state:=public.bf_beastdoku_complete(u,small_puzzle_id,version,small_solution);
   assert state->'puzzle'->'receipt'->>'account_xp'='400';
   assert state->'puzzle'->'receipt'->>'coins'='200';
  assert state->'stats'->>'easiest_completed'='1';
   assert (select total_xp=base_xp+2800 from public.profiles where id=u);
   assert (select balance=base_balance+1400+100*((select level from public.profiles where id=u)-base_level) from public.bf_wallets where user_id=u);
  state:=public.bf_beastdoku_complete(u,small_puzzle_id,version,small_solution);
   assert (select total_xp=base_xp+2800 from public.profiles where id=u);
  assert (select count(*)=1 from public.bf_minigame_records where user_id=u and game='beastdoku' and mode='easiest' and outcome='win');
  assert (public.bf_minigame_records(u)->'beastdoku'->>'easiest')='1';
 assert not has_function_privilege('authenticated','public.bf_beastdoku_hint(uuid,uuid,uuid)','execute');
    raise notice 'PASS: Easiest and Normal retain 10 checks, Hard is limited to 5, checks persist green/red cell results without exposing the solution, idempotent requests, rewards, and completion records.';
end $$;
rollback;
