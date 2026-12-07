begin;
select set_config('bf.golden_roll_suppressed','on',true);

do $test$
declare
  uid uuid:=gen_random_uuid();
  first_parent uuid:=gen_random_uuid();
  second_parent uuid:=gen_random_uuid();
  fusion_id uuid;
  current_quest jsonb;
  claim_result jsonb;
  failed_attempt boolean:=false;
  fusion_index integer;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(uid,'fusion-milestones-'||uid||'@test.invalid',jsonb_build_object('username','FusionMilestoneQA'));
  perform set_config('request.jwt.claim.sub',uid::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  perform public.initialize_profile();

  insert into public.bf_wallets(user_id,balance) values(uid,100000)
  on conflict(user_id) do update set balance=excluded.balance;
  insert into public.bf_care_wallets(user_id,fusion_cells) values(uid,100)
  on conflict(user_id) do update set fusion_cells=excluded.fusion_cells;

  insert into public.cards(id,owner_id,name,element,power,category,rarity,copies)
  values
    (first_parent,uid,'Fusion Milestone Parent A','Air',2,'Animal','common',40),
    (second_parent,uid,'Fusion Milestone Parent B','Water',3,'Animal','common',40);

  current_quest:=(
    select q.item from jsonb_array_elements(public.bf_quest_state()) as q(item)
    where q.item->>'id'='fusions_created'
  );
  assert current_quest->>'period'='lifetime'
    and (current_quest->>'progress')::integer=0
    and (current_quest->>'target')::integer=5
    and current_quest->>'completed'='false',
    'The board starts the Fusion milestone at 0 of 5';

  begin
    perform public.bf_fusion_create(
      'Failed Fusion Milestone Attempt','Air','Water',4,
      array[gen_random_uuid(),gen_random_uuid()],null,false
    );
  exception when others then
    failed_attempt:=true;
  end;
  assert failed_attempt,'The invalid Fusion attempt must fail';
  assert public.bf_quest_progress(uid,'fusion',null,null,null)=0,
    'A failed Fusion attempt does not advance the milestone';

  for fusion_index in 1..4 loop
    insert into public.cards(owner_id,name,element,power,category,rarity,copies,recipe,fusion_duplicate_confirmed)
    values(uid,'Successful Fusion Fixture '||fusion_index,'Air',4,'Fusion','common',1,
      jsonb_build_object('parents',jsonb_build_array(first_parent,second_parent)),true);
  end loop;
  current_quest:=(
    select q.item from jsonb_array_elements(public.bf_quest_state()) as q(item)
    where q.item->>'id'='fusions_created'
  );
  assert (current_quest->>'progress')::integer=4
    and (current_quest->>'target')::integer=5
    and current_quest->>'completed'='false',
    'Four successful creations remain short of the first milestone';

  insert into public.cards(owner_id,name,element,power,category,rarity,copies,recipe,fusion_duplicate_confirmed)
  values(uid,'Successful Fusion Fixture 5','Air',4,'Fusion','common',1,
    jsonb_build_object('parents',jsonb_build_array(first_parent,second_parent)),true)
  returning id into fusion_id;
  perform public.bf_quest_record_event(
    uid,'fusion-created:'||fusion_id::text,'fusions_created','fusion_lab',1,clock_timestamp()
  );
  assert public.bf_quest_progress(uid,'fusion',null,null,null)=5,
    'Retrying the same successful Fusion event does not add progress twice';

  current_quest:=(
    select q.item from jsonb_array_elements(public.bf_quest_state()) as q(item)
    where q.item->>'id'='fusions_created'
  );
  assert (current_quest->>'progress')::integer=5
    and (current_quest->>'target')::integer=5
    and current_quest->>'completed'='true'
    and (current_quest#>>'{rewards,coins}')::integer=500
    and (current_quest#>>'{rewards,accountXp}')::integer=500
    and (current_quest#>>'{rewards,randomCrates}')::integer=1,
    'The first completed milestone appears with the existing lifetime reward';
  claim_result:=public.bf_quest_claim('fusions_created','lifetime');
  assert (claim_result->>'coins')::integer=500
    and (claim_result->>'account_xp')::integer=500
    and claim_result->>'random_crate' is not null,
    'Claiming grants the established lifetime reward exactly once';

  current_quest:=(
    select q.item from jsonb_array_elements(public.bf_quest_state()) as q(item)
    where q.item->>'id'='fusions_created'
  );
  assert (current_quest->>'progress')::integer=5
    and (current_quest->>'target')::integer=10
    and current_quest->>'completed'='false',
    'After claiming five, the next milestone targets ten';

  for fusion_index in 6..9 loop
    insert into public.cards(owner_id,name,element,power,category,rarity,copies,recipe,fusion_duplicate_confirmed)
    values(uid,'Successful Fusion Fixture '||fusion_index,'Air',4,'Fusion','common',1,
      jsonb_build_object('parents',jsonb_build_array(first_parent,second_parent)),true);
  end loop;
  current_quest:=(
    select q.item from jsonb_array_elements(public.bf_quest_state()) as q(item)
    where q.item->>'id'='fusions_created'
  );
  assert (current_quest->>'progress')::integer=9
    and (current_quest->>'target')::integer=10
    and current_quest->>'completed'='false',
    'Nine successful creations remain short of the second milestone';

  insert into public.cards(owner_id,name,element,power,category,rarity,copies,recipe,fusion_duplicate_confirmed)
  values(uid,'Successful Fusion Fixture 10','Air',4,'Fusion','common',1,
    jsonb_build_object('parents',jsonb_build_array(first_parent,second_parent)),true);
  claim_result:=public.bf_quest_claim('fusions_created','lifetime');
  assert (claim_result->>'coins')::integer=500
    and (claim_result->>'account_xp')::integer=500,
    'The second milestone uses the same reward contract';

  for fusion_index in 11..14 loop
    insert into public.cards(owner_id,name,element,power,category,rarity,copies,recipe,fusion_duplicate_confirmed)
    values(uid,'Successful Fusion Fixture '||fusion_index,'Air',4,'Fusion','common',1,
      jsonb_build_object('parents',jsonb_build_array(first_parent,second_parent)),true);
  end loop;
  current_quest:=(
    select q.item from jsonb_array_elements(public.bf_quest_state()) as q(item)
    where q.item->>'id'='fusions_created'
  );
  assert (current_quest->>'progress')::integer=14
    and (current_quest->>'target')::integer=15
    and current_quest->>'completed'='false',
    'Fourteen successful creations remain short of the third milestone';

  insert into public.cards(owner_id,name,element,power,category,rarity,copies,recipe,fusion_duplicate_confirmed)
  values(uid,'Successful Fusion Fixture 15','Air',4,'Fusion','common',1,
    jsonb_build_object('parents',jsonb_build_array(first_parent,second_parent)),true);
  current_quest:=(
    select q.item from jsonb_array_elements(public.bf_quest_state()) as q(item)
    where q.item->>'id'='fusions_created'
  );
  assert (current_quest->>'progress')::integer=15
    and (current_quest->>'target')::integer=15
    and current_quest->>'completed'='true'
    and (current_quest#>>'{rewards,fusionCells}')::integer=1,
    'The third milestone becomes claimable and previews the existing third-claim cell bonus';
  claim_result:=public.bf_quest_claim('fusions_created','lifetime');
  assert (claim_result->>'fusion_cells')::integer=1,
    'The third Fusion milestone grants the existing Fusion Cell bonus';

  current_quest:=(
    select q.item from jsonb_array_elements(public.bf_quest_state()) as q(item)
    where q.item->>'id'='fusions_created'
  );
  assert (current_quest->>'progress')::integer=15
    and (current_quest->>'target')::integer=20
    and current_quest->>'completed'='false',
    'After claiming fifteen, the next milestone targets twenty';
  assert (
    select array_agg(c.milestone_target order by c.milestone_target)=array[5,10,15]
    from public.bf_quest_claims c
    where c.user_id=uid and c.period='lifetime' and c.quest_id='fusions_created'
  ),'Claims are recorded exactly once at five, ten, and fifteen';

  raise notice 'PASS: Fusion milestones advance every five successful creations, ignore failures and duplicate events, and preserve lifetime claims and rewards.';
end
$test$;

rollback;
