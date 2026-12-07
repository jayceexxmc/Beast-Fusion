begin;
select set_config('bf.golden_roll_suppressed','on',true);

do $test$
declare
  uid uuid:=gen_random_uuid();
  preexisting_uid uuid:='82200000-0000-0000-0000-000000000001';
  peggle_run_id uuid;
  level_id uuid;
  result jsonb;
  level_number integer;
begin
  perform set_config('request.jwt.claim.sub',preexisting_uid::text,true);
  assert (
    select (q.item->>'progress')::integer=7
      and (q.item->>'target')::integer=5
      and (q.item->>'completed')::boolean
    from jsonb_array_elements(public.bf_quest_state()) q(item)
    where q.item->>'id'='wins:beast-peggle:solo'
  ),'Historical Peggle wins are reflected in lifetime milestone progress';
  assert (
    select count(*)=1 and sum(amount)=7
    from public.bf_quest_events
    where user_id=preexisting_uid
      and event_kind='minigame_win'
      and dimension='beast-peggle:solo'
  ),'The baseline records prior wins once without duplicating progress';

  insert into auth.users(id,email,raw_user_meta_data)
  values(uid,'beast-peggle-milestone-'||uid||'@test.invalid',
    jsonb_build_object('username','BeastPeggleMilestoneQA'));
  perform set_config('request.jwt.claim.sub',uid::text,true);
  perform public.initialize_profile();

  assert (
    select count(*)=1
    from jsonb_array_elements(public.bf_quest_state()) q(item)
    where q.item->>'id'='wins:trophy_wars:solo'
  ),'Trophy Wars solo milestone appears exactly once on the quest board';

  assert (
    select q.item->>'title'='Win solo Beast Peggle levels'
      and (q.item->>'progress')::integer=0
      and (q.item->>'target')::integer=5
    from jsonb_array_elements(public.bf_quest_state()) q(item)
    where q.item->>'id'='wins:beast-peggle:solo'
  ),'Beast Peggle level milestone is visible with its first five-win target';

  insert into public.bf_peggle_runs(user_id,status,ended_at)
  values(uid,'closed',clock_timestamp())
  returning id into peggle_run_id;

  for level_number in 1..5 loop
    insert into public.bf_peggle_levels(
      run_id,user_id,request_id,level_number,seed
    ) values (
      peggle_run_id,uid,'peggle-milestone-'||level_number,level_number,
      'milestone-seed-'||level_number
    ) returning id into level_id;
    update public.bf_peggle_levels
    set status='won',ended_at=clock_timestamp()
    where id=level_id;
  end loop;

  update public.bf_peggle_levels
  set status='won'
  where public.bf_peggle_levels.run_id=peggle_run_id and status='won';
  assert (
    select count(*)=5
    from public.bf_quest_events
    where user_id=uid and event_kind='minigame_win'
      and dimension='beast-peggle:solo'
  ),'Each won Peggle level is captured once, even if its status is saved again';

  assert (
    select (q.item->>'progress')::integer=5
      and (q.item->>'target')::integer=5
      and (q.item->>'completed')::boolean
    from jsonb_array_elements(public.bf_quest_state()) q(item)
    where q.item->>'id'='wins:beast-peggle:solo'
  ),'Five completed Peggle levels complete the first milestone';

  result:=public.bf_quest_claim('wins:beast-peggle:solo','lifetime');
  assert (result->>'coins')::integer=500 and (result->>'account_xp')::integer=500,
    'The milestone keeps the existing lifetime quest reward';
  assert (
    select (q.item->>'progress')::integer=5
      and (q.item->>'target')::integer=10
      and not (q.item->>'completed')::boolean
    from jsonb_array_elements(public.bf_quest_state()) q(item)
    where q.item->>'id'='wins:beast-peggle:solo'
  ),'Claiming advances the next target without erasing lifetime progress';

  for level_number in 6..10 loop
    insert into public.bf_peggle_levels(
      run_id,user_id,request_id,level_number,seed
    ) values (
      peggle_run_id,uid,'peggle-milestone-'||level_number,level_number,
      'milestone-seed-'||level_number
    ) returning id into level_id;
    update public.bf_peggle_levels
    set status='won',ended_at=clock_timestamp()
    where id=level_id;
  end loop;

  result:=public.bf_quest_claim('wins:beast-peggle:solo','lifetime');
  assert (result->>'coins')::integer=500 and (result->>'account_xp')::integer=500,
    'The second five-level milestone also uses the existing reward';
  assert (
    select count(*)=2
    from public.bf_quest_claims
    where user_id=uid and period='lifetime'
      and quest_id='wins:beast-peggle:solo'
  ),'Repeated claims are limited to completed five-level milestones';

  begin
    perform public.bf_quest_claim('wins:beast-peggle:solo','lifetime');
    raise exception 'An incomplete third milestone should not be claimable';
  exception when others then
    if sqlerrm not like '%Complete the quest before claiming its reward%' then raise;end if;
  end;
  assert (
    select count(*)=2
    from public.bf_quest_claims
    where user_id=uid and period='lifetime'
      and quest_id='wins:beast-peggle:solo'
  ),'A rejected repeat claim does not create another receipt';

  raise notice 'PASS: Beast Peggle level wins feed five-win lifetime milestones and Trophy Wars remains a single quest entry.';
end
$test$;

rollback;
