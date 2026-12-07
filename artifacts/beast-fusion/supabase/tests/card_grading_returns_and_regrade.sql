\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_delayed_card uuid;
  v_expedited_card uuid;
  v_first jsonb;
  v_retry jsonb;
  v_regrade jsonb;
  v_instant jsonb;
  v_instant_regrade jsonb;
  v_state jsonb;
  v_inbox jsonb;
  v_copy jsonb;
  v_old_grade integer;
  v_market jsonb;
  v_regrade_copy uuid;
  v_first_request uuid:=gen_random_uuid();
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,v_user::text||'@grade.test','{"username":"GradingReturnQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();

  insert into public.bf_wallets(user_id,balance)
  values(v_user,10000)
  on conflict(user_id) do update set balance=excluded.balance;

  insert into public.cards(owner_id,name,element,power,category,description,copies)
  values(v_user,'Delayed Grade Test','Earth',3,'Animal','Delayed grading fixture',1)
  returning id into v_delayed_card;
  insert into public.cards(owner_id,name,element,power,category,description,copies)
  values(v_user,'Expedited Grade Test','Air',4,'Animal','Expedited grading fixture',1)
  returning id into v_expedited_card;

  v_first:=public.bf_card_grade_submit(v_delayed_card,v_first_request,null,false);
  assert v_first->>'status'='pending';
  assert v_first->>'grade' is null;
  assert (v_first->>'coins_spent')::integer=1000;
  assert (v_first->>'result_due_at')::timestamptz>clock_timestamp()+interval '23 hours';
  v_regrade_copy:=(v_first->>'grade_copy_id')::uuid;

  v_retry:=public.bf_card_grade_submit(v_delayed_card,v_first_request,null,false);
  assert v_retry->>'status'='pending';
  assert v_retry->>'already_applied'='true';
  assert (select balance=9000 from public.bf_wallets where user_id=v_user);

  v_market:=public.bf_trade_market_state_unchecked();
  assert not exists(
    select 1 from jsonb_array_elements(v_market#>'{inventory,graded_cards}') item
    where item->>'id'=v_regrade_copy::text
  ),'A pending grade must not be listed as a tradable graded card';

  update public.bf_card_grading_requests
  set result_due_at=clock_timestamp()-interval '1 second'
  where user_id=v_user and grade_copy_id=v_regrade_copy;
  update public.bf_card_grades
  set result_due_at=clock_timestamp()-interval '1 second'
  where id=v_regrade_copy;
  v_state:=public.bf_card_grading_state();
  select value into v_copy
  from jsonb_array_elements(v_state) as copies(value)
  where value->>'id'=v_regrade_copy::text;
  assert v_copy->>'grade_status'='graded';
  assert (v_copy->>'grade')::integer between 1 and 10;
  v_old_grade:=(v_copy->>'grade')::integer;

  v_regrade:=public.bf_card_grade_submit(v_delayed_card,gen_random_uuid(),v_regrade_copy,false);
  assert v_regrade->>'status'='pending';
  assert v_regrade->>'regrade'='true';
  assert (v_regrade->>'coins_spent')::integer=1000;
  v_state:=public.bf_card_grading_state();
  select value into v_copy
  from jsonb_array_elements(v_state) as copies(value)
  where value->>'id'=v_regrade_copy::text;
  assert (v_copy->>'grade')::integer=v_old_grade,'The existing grade must remain until regrading finishes';
  assert (v_copy->>'regrade_count')::integer=1;
  assert (v_copy->>'pending_regrade')::boolean;

  update public.bf_card_grading_requests
  set result_due_at=clock_timestamp()-interval '1 second'
  where user_id=v_user and grade_copy_id=v_regrade_copy and status='pending';
  update public.bf_card_grades
  set result_due_at=clock_timestamp()-interval '1 second'
  where id=v_regrade_copy;
  v_state:=public.bf_card_grading_state();
  select value into v_copy
  from jsonb_array_elements(v_state) as copies(value)
  where value->>'id'=v_regrade_copy::text;
  assert v_copy->>'grade_status'='graded';
  assert not (v_copy->>'pending_regrade')::boolean;

  begin
    perform public.bf_card_grade_submit(v_delayed_card,gen_random_uuid(),v_regrade_copy,false);
    raise exception 'BFA regrade unexpectedly allowed a second attempt';
  exception when others then
    if sqlerrm not like '%one regrade attempt%' then raise; end if;
  end;

  assert v_expedited_card is distinct from v_delayed_card,
    'The expedited grading fixture must use a separate card.';
  assert exists(
    select 1 from public.cards
    where id=v_expedited_card and owner_id=v_user and copies=1
  ),'The expedited grading fixture must have one owned copy.';
  assert not exists(
    select 1 from public.bf_card_grades
    where card_id=v_expedited_card and owner_id=v_user
  ),'The expedited grading fixture must start ungraded.';
  v_instant:=public.bf_card_grade_submit(v_expedited_card,gen_random_uuid(),null,true);
  assert v_instant->>'status'='complete';
  assert (v_instant->>'grade')::integer between 1 and 10;
  assert (v_instant->>'coins_spent')::integer=2000;
  assert exists(
    select 1 from public.cards
    where id=v_expedited_card and owner_id=v_user and source_catalog_id is null
  ),'The expedited fixture must represent a player-created card without a catalog source.';
  v_inbox:=public.bf_inbox_list(0);
  assert exists(
    select 1
    from jsonb_array_elements(v_inbox->'messages') as messages(value)
    where value#>>'{bfa_grade_result,card_id}'=v_expedited_card::text
      and value#>>'{bfa_grade_result,card,name}'='Expedited Grade Test'
      and value#>>'{bfa_grade_result,card,description}'='Expedited grading fixture'
      and value#>'{bfa_grade_result,card,scientific_name}'='null'::jsonb
  ),'An expedited custom-card result should preserve its description and arrive without a catalog scientific name.';
  v_instant_regrade:=public.bf_card_grade_submit(
    v_expedited_card,gen_random_uuid(),(v_instant->>'grade_copy_id')::uuid,true
  );
  assert v_instant_regrade->>'status'='complete';
  assert v_instant_regrade->>'regrade'='true';
  assert (v_instant_regrade->>'coins_spent')::integer=2000;
  assert (select balance=4000 from public.bf_wallets where user_id=v_user);
  assert (select roll_cost=2000 from public.bf_trophy_machines where lower(name)='trophy machine');
end
$test$;

rollback;
