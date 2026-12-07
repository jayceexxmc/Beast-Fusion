begin;

do $test$
declare
  u uuid:=gen_random_uuid();
  c uuid;
  result_value jsonb;
  repeated_value jsonb;
  race_event_id uuid;
  placement integer;
  prize integer;
  processed_count integer;
  pet_xp_before bigint;
  pet_xp_after bigint;
  expected_pet_xp integer;
  target_place integer;
  bot_index integer;
  bot_place integer;
  expected_medals integer:=0;
  expected_total_pet_xp bigint:=0;
begin
  perform set_config('bf.weekend_skip_xp','true',true);
  insert into auth.users(id,email,raw_user_meta_data)
  values(u,u::text||'@decathlon.test',jsonb_build_object('username','DecathlonQA'||left(u::text,8)));
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.initialize_profile();

  select id into c
  from public.cards
  where owner_id=u and category='Animal'
  order by id
  limit 1;
  assert c is not null, 'The test player needs a starter animal';
  perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));
  select xp into pet_xp_before from public.bf_companions where user_id=u and card_id=c;

  for target_place in 1..10 loop
    insert into public.bf_care_decathlon_events(sport,primary_stat,status,starts_at,ends_at,created_by)
    values('100m Sprint','speed','running',clock_timestamp(),clock_timestamp()+interval '1 hour',u)
    returning id into race_event_id;

    insert into public.bf_care_decathlon_racers(
      event_id,lane_number,user_id,card_id,is_bot,runner_name,card_snapshot,
      primary_stat_points,luck_points,performance_score
    )
    values(
      race_event_id,1,u,c,false,'Decathlon Test Pet',
      public.bf_care_decathlon_card_snapshot(c),10,1,11-target_place
    );

    for bot_index in 1..9 loop
      bot_place:=bot_index;
      if bot_place>=target_place then bot_place:=bot_place+1;end if;
      insert into public.bf_care_decathlon_racers(
        event_id,lane_number,source_card_id,is_bot,runner_name,card_snapshot,
        primary_stat_points,luck_points,performance_score
      )
      values(
        race_event_id,bot_index+1,c,true,'Offline Test Rival '||bot_index,
        public.bf_care_decathlon_card_snapshot(c),10,1,11-bot_place
      );
    end loop;

    result_value:=public.bf_care_decathlon('state',jsonb_build_object('card_id',c));
    assert (result_value->'event'->>'id')::uuid=race_event_id,
      'The test pet should see its own event, not another player’s race';
    assert jsonb_array_length(result_value->'event'->'racers')=10,
      'Every event must have ten racers';
    assert (result_value->'event'->>'status')='running', 'A new event should run for one hour';
    assert (
      select count(*)=9
      from jsonb_array_elements(result_value->'event'->'racers') racer
      where (racer->>'is_bot')::boolean
    ), 'The synthetic field should contain nine offline pet bots';
    assert (
      select bool_and((racer->>'place')::integer=ordinality)
      from jsonb_array_elements(result_value->'event'->'racers') with ordinality as ranked(racer,ordinality)
    ), 'The standings should number racers by their current projected placement';
    assert (
      select count(*)=1 and min((racer->>'place')::integer)=target_place
      from jsonb_array_elements(result_value->'event'->'racers') racer
      where (racer->>'is_mine')::boolean
    ), 'Each standing should show the test pet’s correct projected placement';
    assert not (result_value::text like '%'||u::text||'%'), 'Race responses must not expose account IDs';
    assert (
      select bool_and(
        racer->'card'->>'owner_id'='00000000-0000-0000-0000-000000000000'
        and racer->'card'->>'image_path' is null
      )
      from jsonb_array_elements(result_value->'event'->'racers') racer
    ), 'Every displayed card must use a sanitized identity and never expose private artwork';

    update public.bf_care_decathlon_events
    set starts_at=clock_timestamp()-interval '1 hour'+make_interval(secs=>target_place),
        ends_at=clock_timestamp()-interval '1 second'
    where id=race_event_id;
    processed_count:=public.bf_care_decathlon_process_due_events(race_event_id);
    assert processed_count=1, 'The background processor should settle a due event';
    result_value:=public.bf_care_decathlon('state',jsonb_build_object('card_id',c));
    placement:=(result_value->'event'->>'placement')::integer;
    prize:=(result_value->'event'->>'medals_awarded')::integer;
    expected_pet_xp:=(11-target_place)*100;
    assert (result_value->'event'->>'status')='finished', 'The event should settle after its one-hour deadline';
    assert placement=target_place, 'The player must receive the planned final placement';
    assert prize=(11-placement)*10, 'Placement medals should descend by ten from 100 to 10';
    expected_medals:=expected_medals+prize;
    expected_total_pet_xp:=expected_total_pet_xp+expected_pet_xp;
    assert (result_value->>'medal_balance')::integer=expected_medals,
      'The medal balance should include each placement prize';
    select xp into pet_xp_after from public.bf_companions where user_id=u and card_id=c;
    assert pet_xp_after-pet_xp_before=expected_pet_xp,
      'Pet XP should descend from 1,000 in first place to 100 in tenth place';
    pet_xp_before:=pet_xp_after;
    assert (
      select count(*)=1 and min(pet_xp_awarded)=expected_pet_xp
      from public.bf_care_decathlon_medal_ledger
      where user_id=u and event_id=race_event_id
    ), 'The exactly-once ledger should record the Pet XP prize';
    assert (
      select count(*)=1 and min((racer->>'pet_xp_awarded')::integer)=expected_pet_xp
      from jsonb_array_elements(result_value->'event'->'racers') racer
      where (racer->>'is_mine')::boolean
    ), 'Finished race standings should report the Pet XP prize';

    repeated_value:=public.bf_care_decathlon('state',jsonb_build_object('card_id',c));
    assert (repeated_value->>'medal_balance')::integer=expected_medals,
      'Refreshing results must not award medals twice';
    select xp into pet_xp_after from public.bf_companions where user_id=u and card_id=c;
    assert pet_xp_after=pet_xp_before, 'Refreshing results must not award Pet XP twice';
    assert (
      select count(*)=1
        and bool_and(m.title='Decathlon results are in'
          and m.action_path='/minigames/care'
          and m.body like '%'||(result_value->'event'->>'sport')||'%'
          and m.body like '%medals earned%'
          and m.body like '%'||expected_pet_xp::text||' Pet XP%')
      from public.bf_inbox_recipients r
      join public.bf_inbox_messages m on m.id=r.message_id
      where r.user_id=u
        and m.request_payload->>'kind'='care_decathlon_results'
        and m.request_payload->>'notice_id'='decathlon:'||race_event_id::text
    ), 'The player should receive one Inbox alert with medal and Pet XP results';
  end loop;

  assert expected_medals=550 and expected_total_pet_xp=5500,
    'The full placement schedule should award 100–1,000 Pet XP and 10–100 medals';
  assert (
    select count(*)=10 and sum(pet_xp_awarded)=expected_total_pet_xp
    from public.bf_care_decathlon_medal_ledger
    where user_id=u
  ), 'All ten finished races should have one XP and medal receipt each';
  assert (
    select count(*)=10
    from public.bf_inbox_recipients r
    join public.bf_inbox_messages m on m.id=r.message_id
    where r.user_id=u and m.request_payload->>'kind'='care_decathlon_results'
  ), 'Every completed event should send one results Inbox alert';
  assert has_function_privilege('authenticated','public.bf_care_decathlon(text,jsonb)','EXECUTE');
  assert not has_function_privilege('authenticated','public.bf_care_decathlon_finish_event(uuid)','EXECUTE');
  assert has_function_privilege('service_role','public.bf_care_decathlon_process_due_events(uuid)','EXECUTE');
  assert not has_function_privilege('authenticated','public.bf_care_decathlon_process_due_events(uuid)','EXECUTE');
  assert not has_table_privilege('authenticated','public.bf_care_decathlon_racers','SELECT');
  raise notice 'PASS: Decathlon placements match the standings and award the exact Pet XP schedule and medals once.';
end
$test$;

rollback;
