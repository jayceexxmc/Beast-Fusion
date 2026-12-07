begin;

do $test$
declare
  v_user uuid := gen_random_uuid();
  v_request uuid;
  v_easiest_old uuid;
  v_easiest_new uuid;
  v_normal uuid;
  v_hard uuid;
  v_easy_solution integer[] := array[]::integer[];
  v_nine_solution integer[] := array[]::integer[];
  v_row integer;
  v_col integer;
  v_state jsonb;
  v_active integer;
begin
  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'beastdoku-modes-'||v_user||'@test.invalid','{}'::jsonb);
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();

  for v_row in 0..5 loop
    for v_col in 0..5 loop
      v_easy_solution:=array_append(
        v_easy_solution, mod(v_row*3+v_row/2+v_col,6)+1
      );
    end loop;
  end loop;
  for v_row in 0..8 loop
    for v_col in 0..8 loop
      v_nine_solution:=array_append(
        v_nine_solution, mod(v_row*3+v_row/3+v_col,9)+1
      );
    end loop;
  end loop;

  v_request:=gen_random_uuid();
  v_state:=public.bf_beastdoku_start_for_difficulty(
    v_user,v_request,'easiest',v_easy_solution,v_easy_solution,null
  );
  v_easiest_old:=(v_state#>>'{puzzle,id}')::uuid;

  v_state:=public.bf_beastdoku_start_for_difficulty(
    v_user,gen_random_uuid(),'easy',v_nine_solution,v_nine_solution,null
  );
  v_normal:=(v_state#>>'{puzzle,id}')::uuid;
  v_state:=public.bf_beastdoku_start_for_difficulty(
    v_user,gen_random_uuid(),'normal',v_nine_solution,v_nine_solution,null
  );
  v_hard:=(v_state#>>'{puzzle,id}')::uuid;

  select count(*)::integer into v_active
    from public.bf_beastdoku_puzzles p
   where p.user_id=v_user and p.completed_at is null and p.abandoned_at is null;
  assert v_active=3,'One unfinished puzzle can be kept for each difficulty';

  v_state:=public.bf_beastdoku_state_for_difficulty(v_user,'easiest');
  assert v_state#>>'{puzzle,id}'=v_easiest_old::text,
    'Switching back resumes the saved Easiest puzzle';
  v_state:=public.bf_beastdoku_state_for_difficulty(v_user,'easy');
  assert v_state#>>'{puzzle,id}'=v_normal::text,
    'Normal mode resumes its own saved puzzle';
  v_state:=public.bf_beastdoku_state_for_difficulty(v_user,'normal');
  assert v_state#>>'{puzzle,id}'=v_hard::text,
    'Hard mode resumes its own saved puzzle';

  v_state:=public.bf_beastdoku_start(
    v_user,gen_random_uuid(),'easy',v_nine_solution,v_nine_solution,null
  );
  assert v_state#>>'{puzzle,id}'=v_normal::text,
    'The older start RPC remains unambiguous while multiple modes are active';

  begin
    perform public.bf_beastdoku_start(
      v_user,gen_random_uuid(),'normal',v_nine_solution,v_nine_solution,v_normal
    );
    raise exception 'Expected the legacy RPC to reject replacing a different difficulty';
  exception when others then
    if sqlerrm not like 'Conflict:%' then raise; end if;
  end;

  v_request:=gen_random_uuid();
  v_state:=public.bf_beastdoku_start_for_difficulty(
    v_user,v_request,'easiest',v_easy_solution,v_easy_solution,v_easiest_old
  );
  v_easiest_new:=(v_state#>>'{puzzle,id}')::uuid;
  assert v_easiest_new is distinct from v_easiest_old,
    'Replacing an Easiest puzzle creates a fresh Easiest puzzle';
  assert exists(
    select 1 from public.bf_beastdoku_puzzles p
     where p.id=v_easiest_old and p.user_id=v_user and p.abandoned_at is not null
  ),'Explicit replacement only abandons the old puzzle in that difficulty';
  assert exists(
    select 1 from public.bf_beastdoku_puzzles p
     where p.id=v_normal and p.user_id=v_user and p.abandoned_at is null
  ),'Replacing one difficulty leaves the Normal puzzle intact';
  assert exists(
    select 1 from public.bf_beastdoku_puzzles p
     where p.id=v_hard and p.user_id=v_user and p.abandoned_at is null
  ),'Replacing one difficulty leaves the Hard puzzle intact';

  v_state:=public.bf_beastdoku_start_for_difficulty(
    v_user,v_request,'easiest',v_easy_solution,v_easy_solution,null
  );
  assert v_state#>>'{puzzle,id}'=v_easiest_new::text,
    'Retrying the same start request resumes its original puzzle';

  raise notice 'PASS: all three difficulties keep separate active puzzles; replacing one never abandons another.';
end
$test$;

rollback;
