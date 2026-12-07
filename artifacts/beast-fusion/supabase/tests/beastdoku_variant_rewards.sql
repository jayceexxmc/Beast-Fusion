begin;
do $test$
declare
 uid uuid:=gen_random_uuid();
 identity text;
 p_variant_id uuid;
 puzzle_id uuid;
 solution integer[]:=array[
  5,3,4,6,7,8,9,1,2, 6,7,2,1,9,5,3,4,8, 1,9,8,3,4,2,5,6,7,
  8,5,9,7,6,1,4,2,3, 4,2,6,8,5,3,7,9,1, 7,1,3,9,2,4,8,5,6,
  9,6,1,5,3,7,2,8,4, 2,8,7,4,1,9,6,3,5, 3,4,5,2,8,6,1,7,9
 ];
 result jsonb;
 repeated jsonb;
 n integer;
begin
 insert into auth.users(id,email,raw_user_meta_data)
  values(uid,'beastdoku-variant-'||uid||'@test.invalid',jsonb_build_object('username','BeastdokuVariantQA'));
 perform set_config('request.jwt.claim.sub',uid::text,true);
 perform public.initialize_profile();
 select 'animal:'||id::text into identity
   from public.bf_animal_catalog
  where not public.bf_catalog_retired('animal:'||id::text)
  limit 1;
 assert identity is not null,'QA needs an active animal to parent the test variant';

 insert into public.bf_card_variants(
   parent_identity,label,created_by,create_request,exclusive,beastdoku_reward
 ) values(
   identity,'Beastdoku QA '||left(uid::text,8),uid,gen_random_uuid(),true,true
 ) returning id into p_variant_id;

 for n in 1..2 loop
  insert into public.bf_beastdoku_puzzles(
   user_id,request_id,number,difficulty,givens,solution,board,completed_at,receipt
  ) values(
   uid,gen_random_uuid(),n,'normal',solution,solution,solution,
   clock_timestamp()-interval '1 day','{}'::jsonb
  );
 end loop;

 insert into public.bf_beastdoku_puzzles(user_id,request_id,number,difficulty,givens,solution,board)
  values(uid,gen_random_uuid(),3,'normal',solution,solution,solution)
  returning id into puzzle_id;
 result:=public.bf_beastdoku_complete(uid,puzzle_id,1,solution);
 assert result#>>'{puzzle,receipt,variant_milestone,wins_required}'='3',
  'Hard variant milestone should trigger at three wins';
 assert result#>>'{puzzle,receipt,variant_milestone,variant,id}'=p_variant_id::text,
  'Hard milestone awards an eligible Beastdoku variant';
 assert (result#>>'{puzzle,receipt,variant_milestone,variant,beastdoku_reward}')::boolean,
  'Award receipt identifies a Beastdoku reward';

 repeated:=public.bf_beastdoku_complete(uid,puzzle_id,2,solution);
 assert repeated#>>'{puzzle,receipt,variant_milestone,variant,id}'=p_variant_id::text,
  'Retry returns the same saved award';
 assert (
   select own.copies=1 from public.bf_variant_ownership own
    where own.user_id=uid and own.variant_id=p_variant_id
  ),'Retry does not duplicate variant ownership';

 for n in 4..6 loop
  insert into public.bf_beastdoku_puzzles(user_id,request_id,number,difficulty,givens,solution,board)
   values(uid,gen_random_uuid(),n,'normal',solution,solution,solution)
   returning id into puzzle_id;
  result:=public.bf_beastdoku_complete(uid,puzzle_id,1,solution);
 end loop;
 assert result#>>'{puzzle,receipt,variant_milestone,wins_required}'='3',
  'The next Hard milestone also uses three wins';
 assert result#>'{puzzle,receipt,variant_milestone,variant}'='null'::jsonb,
  'Already-owned variants are not duplicated';
 assert (
   select count(*)=1 from public.bf_variant_ownership own
    where own.user_id=uid and own.variant_id=p_variant_id
  ),'Only one copy is awarded';
 raise notice 'PASS: hard three-win award, saved retry, and owned-variant exclusion.';
end
$test$;
rollback;
