\set ON_ERROR_STOP on
\if :{?allow_rollback_test}
\else
\echo 'Refusing to run without -v allow_rollback_test=on; this script creates a fixture inside a transaction and rolls it back.'
\quit 3
\endif
begin;
do $$
declare
  v_user uuid := gen_random_uuid();
  v_request uuid := gen_random_uuid();
  v_hint_request uuid := gen_random_uuid();
  v_puzzle_id uuid;
  v_solution integer[];
  v_givens integer[];
  v_board integer[];
  v_state jsonb;
  v_index integer;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,'beastdoku-check-'||v_user||'@game.test',jsonb_build_object('username','BeastdokuCheck'));
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();

  select array_agg(((r*3+r/3+c)%9)+1 order by r,c)
  into v_solution
  from generate_series(0,8) r cross join generate_series(0,8) c;
  select array_agg(case when n in (1,2,28) then 0 else v_solution[n] end order by n)
  into v_givens
  from generate_series(1,81) n;

  v_state := public.bf_beastdoku_start(v_user,v_request,'normal',v_givens,v_solution);
  v_puzzle_id := (v_state->'puzzle'->>'id')::uuid;
  assert v_state->'puzzle'->>'hints_remaining' = '5';

  v_board := v_givens;
  v_board[1] := v_solution[2];
  v_state := public.bf_beastdoku_save(v_user,v_puzzle_id,1,v_board);
  v_state := public.bf_beastdoku_hint(v_user,v_puzzle_id,v_hint_request);
  assert v_state->'puzzle'->>'hints_remaining' = '4';
  assert v_state->'puzzle'->'hinted_cells' = '[0]'::jsonb;
  assert jsonb_array_length(v_state->'puzzle'->'checked_cells') = 79;
  assert (v_state->'puzzle'->'checked_cells') @> '[3]'::jsonb;
  assert (v_state->'puzzle'->'checked_cells') @> '[0]'::jsonb;
  assert not (v_state->'puzzle' ? 'solution');
  v_state := public.bf_beastdoku_hint(v_user,v_puzzle_id,v_hint_request);
  assert v_state->'puzzle'->>'hints_remaining' = '4';

  for v_index in 1..4 loop
    v_state := public.bf_beastdoku_hint(v_user,v_puzzle_id,gen_random_uuid());
  end loop;
  assert v_state->'puzzle'->>'hints_remaining' = '0';

  v_state := public.bf_beastdoku_save(v_user,v_puzzle_id,2,v_solution);
  assert v_state->'puzzle'->'hinted_cells' = '[]'::jsonb;
  assert v_state->'puzzle'->'checked_cells' = '[]'::jsonb;

  v_state := public.bf_beastdoku_start(v_user,gen_random_uuid(),'easy',v_givens,v_solution,v_puzzle_id);
  assert v_state->'puzzle'->>'hints_remaining' = '10';
  raise notice 'PASS: Hard has five idempotent checks; correct and incorrect cells are returned separately; Easy retains ten; edits clear stale highlights.';
end $$;
rollback;
