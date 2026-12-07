\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_history_user uuid:='82800000-0000-0000-0000-000000000001';
  v_user_id uuid:=gen_random_uuid();
  v_single_request uuid:=gen_random_uuid();
  v_multi_request uuid:=gen_random_uuid();
  v_capped_request uuid:=gen_random_uuid();
  v_final_request uuid:=gen_random_uuid();
  v_result jsonb;
  v_quest jsonb;
  v_reference_quest jsonb;
  v_claimed_count integer;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable database only.';
  end if;

  if array[
      public.bf_quest_milestone_target('care_levels_claimed',0),
      public.bf_quest_milestone_target('care_levels_claimed',1),
      public.bf_quest_milestone_target('care_levels_claimed',2),
      public.bf_quest_milestone_target('care_levels_claimed',9)
    ] is distinct from array[10,20,30,100] then
    raise exception 'Care Den milestones must advance in 10-level increments';
  end if;

  perform set_config('request.jwt.claim.sub',v_history_user::text,true);
  select item into v_quest
  from jsonb_array_elements(public.bf_quest_state()) q(item)
  where item->>'id'='care_levels_claimed';
  assert v_quest->>'title'='Care Den level-ups'
    and (v_quest->>'progress')::bigint=25
    and (v_quest->>'target')::integer=10
    and (v_quest->>'completed')::boolean,
    'Historical multi-level Care Den claims are backfilled into lifetime progress';
  assert (
    select count(*)=1 and sum(amount)=25
    from public.bf_quest_events
    where user_id=v_history_user
      and event_kind='care_levels_claimed'
      and dimension='care_den'
  ),'The historical claim is recorded once with its complete level count';

  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user_id,'care-level-milestone-'||v_user_id||'@test.invalid',
    jsonb_build_object('username','CareMilestoneQA'||left(v_user_id::text,8)));
  perform set_config('request.jwt.claim.sub',v_user_id::text,true);
  perform public.initialize_profile();

  insert into public.bf_care_level_batch_receipts(
    user_id,request_id,action,request_payload,event
  ) values(
    v_user_id,v_single_request,'claim_level',
    jsonb_build_object('level',1,'claim_all',false,'request_id',v_single_request),
    jsonb_build_object('kind','level','level_before',1,'level_after',2,'levels_claimed',1)
  );
  -- The real claim function replays its receipt on a retry; the unique batch
  -- identity must therefore never create a second quest event.
  insert into public.bf_care_level_batch_receipts(
    user_id,request_id,action,request_payload,event
  ) values(
    v_user_id,v_single_request,'claim_level',
    jsonb_build_object('level',1,'claim_all',false,'request_id',v_single_request),
    jsonb_build_object('kind','level','level_before',1,'level_after',2,'levels_claimed',1)
  ) on conflict(user_id,request_id) do nothing;
  assert (
    select count(*)=1 and sum(amount)=1
    from public.bf_quest_events
    where user_id=v_user_id
      and event_kind='care_levels_claimed'
      and event_key='care-level-claim:'||v_single_request::text
  ),'Retrying a single-level claim does not add quest progress twice';

  insert into public.bf_care_level_batch_receipts(
    user_id,request_id,action,request_payload,event
  ) values(
    v_user_id,v_multi_request,'claim_level',
    jsonb_build_object('level',2,'claim_all',true,'request_id',v_multi_request),
    jsonb_build_object('kind','level','level_before',2,'level_after',5,'levels_claimed',3)
  );
  select item into v_quest
  from jsonb_array_elements(public.bf_quest_state()) q(item)
  where item->>'id'='care_levels_claimed';
  assert (v_quest->>'progress')::bigint=4
    and (v_quest->>'target')::integer=10
    and not (v_quest->>'completed')::boolean,
    'Single and multi-level claims combine into one lifetime progress total';

  insert into public.bf_care_level_batch_receipts(
    user_id,request_id,action,request_payload,event
  ) values(
    v_user_id,v_capped_request,'claim_level',
    jsonb_build_object('level',5,'claim_all',true,'request_id',v_capped_request),
    jsonb_build_object('kind','level','level_before',5,'level_after',10,'levels_claimed',5,'more_levels_ready',true)
  );
  insert into public.bf_care_level_batch_receipts(
    user_id,request_id,action,request_payload,event
  ) values(
    v_user_id,v_final_request,'claim_level',
    jsonb_build_object('level',10,'claim_all',true,'request_id',v_final_request),
    jsonb_build_object('kind','level','level_before',10,'level_after',11,'levels_claimed',1,'more_levels_ready',false)
  );

  select item into v_quest
  from jsonb_array_elements(public.bf_quest_state()) q(item)
  where item->>'id'='care_levels_claimed';
  select item into v_reference_quest
  from jsonb_array_elements(public.bf_quest_state()) q(item)
  where item->>'id'='cards_collected';
  assert (v_quest->>'progress')::bigint=10
    and (v_quest->>'target')::integer=10
    and (v_quest->>'completed')::boolean
    and v_quest->'rewards'=v_reference_quest->'rewards',
    'Ten claimed pet levels unlock a milestone with the existing lifetime rewards';

  v_result:=public.bf_quest_claim('care_levels_claimed','lifetime');
  assert (v_result->>'coins')::integer=500
    and (v_result->>'account_xp')::integer=500
    and (v_result->>'fusion_cells')::integer=0
    and v_result->>'random_crate' is not null,
    'The Care Den milestone uses the existing first-milestone payout';
  select item into v_quest
  from jsonb_array_elements(public.bf_quest_state()) q(item)
  where item->>'id'='care_levels_claimed';
  assert (v_quest->>'target')::integer=20
    and (v_quest->>'progress')::bigint=10
    and not (v_quest->>'completed')::boolean,
    'Claiming advances the next target without resetting lifetime progress';

  begin
    perform public.bf_quest_claim('care_levels_claimed','lifetime');
    raise exception 'An incomplete repeat milestone must not be claimable';
  exception when others then
    if sqlerrm not like '%Complete the quest before claiming its reward%' then raise;end if;
  end;
  select count(*) into v_claimed_count
  from public.bf_quest_claims
  where user_id=v_user_id and period='lifetime' and quest_id='care_levels_claimed';
  assert v_claimed_count=1,'An incomplete retry cannot create a second milestone receipt';

  raise notice 'PASS: Care Den lifetime milestones backfill history and count one-level, multi-level, and retried claims exactly once.';
end
$test$;

rollback;
