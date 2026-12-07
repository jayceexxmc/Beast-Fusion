begin;
do $test$
declare u uuid:=gen_random_uuid();v_run uuid;q public.bf_animal_quiz_questions;
 i integer;positions integer[]:='{}';pack jsonb;item jsonb;correct_pos integer;
begin
 assert current_database()='beast_fusion_test','Use the disposable test database';
 insert into auth.users(id,email,raw_user_meta_data) values
  (u,'quiz-order-'||u||'@example.test',jsonb_build_object('username','Order'||left(u::text,8)));
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.initialize_profile();
 perform public.bf_animal_quiz_start(u);
 select id into v_run from public.bf_animal_quiz_runs where user_id=u and status='playing';
 for i in 1..128 loop
  perform public.bf_animal_quiz_make_question(v_run,true);
  select * into q from public.bf_animal_quiz_questions where run_id=v_run order by ordinal desc limit 1;
  assert jsonb_array_length(q.options)=4;
  assert (select count(distinct x->>'id')=4 from jsonb_array_elements(q.options) x);
  select ord::integer into correct_pos from jsonb_array_elements(q.options) with ordinality e(x,ord)
   where x->>'id'=q.correct_choice::text and x->>'name'=q.correct_name;
  assert correct_pos between 1 and 4,'Correct answer ID still matches the pictured animal';
  positions:=array_append(positions,correct_pos);
 end loop;
 assert (select count(distinct x)=4 from unnest(positions) x),'Correct answers occupy every position across generated questions';
 update public.bf_animal_quiz_runs set status='ended',end_reason='browser_left',ended_at=clock_timestamp()
  where id=v_run;
 pack:=public.bf_animal_quiz_offline_prepare(u);
 for item in select value from jsonb_array_elements(pack->'questions') loop
  assert (select count(*)=1 from jsonb_array_elements(item->'options') x
   where x->>'id'=item->>'correct_id' and x->>'name'=item->>'correct_name');
  select ord::integer into correct_pos from jsonb_array_elements(item->'options') with ordinality e(x,ord)
   where x->>'id'=item->>'correct_id';
  positions:=array_append(positions,correct_pos);
 end loop;
 assert exists(select 1 from jsonb_array_elements(pack->'questions') x
  where x#>>'{options,0,id}'<>x->>'correct_id'),'Offline packs no longer put every answer first';
 raise notice 'PASS shuffled online and offline choices, all four answer positions, unique option IDs and unchanged correct-answer mappings.';
end $test$;
rollback;
