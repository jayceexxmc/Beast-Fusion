\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_history_user uuid:='82300000-0000-0000-0000-000000000001';
  v_user uuid:=gen_random_uuid();
  v_opponent uuid:=gen_random_uuid();
  v_host_deck uuid:=gen_random_uuid();
  v_guest_deck uuid:=gen_random_uuid();
  v_complex_match uuid:=gen_random_uuid();
  v_bot_match uuid:=gen_random_uuid();
  v_run uuid:=gen_random_uuid();
  v_battle uuid:=gen_random_uuid();
  v_loss_match uuid:=gen_random_uuid();
  v_retry_match uuid:=gen_random_uuid();
  v_quest jsonb;
  v_complex_quest jsonb;
  v_rogue_quest jsonb;
  v_reference_quest jsonb;
  v_claim jsonb;
  v_milestone_index integer;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable database only.';
  end if;

  perform set_config('request.jwt.claim.sub',v_history_user::text,true);
  select q.item into v_complex_quest
  from jsonb_array_elements(public.bf_quest_state()) q(item)
  where q.item->>'id'='wins:complex:match';
  select q.item into v_rogue_quest
  from jsonb_array_elements(public.bf_quest_state()) q(item)
  where q.item->>'id'='wins:rogue_run:battle';
  select q.item into v_reference_quest
  from jsonb_array_elements(public.bf_quest_state()) q(item)
  where q.item->>'id'='wins:blackjack:dealer';
  assert v_complex_quest->>'title'='Win Complex Mode matches'
    and (v_complex_quest->>'progress')::integer=1
    and (v_complex_quest->>'target')::integer=10,
    'Existing Complex Mode wins are included in the lifetime milestone';
  assert v_rogue_quest->>'title'='Win Rogue Run battles'
    and (v_rogue_quest->>'progress')::integer=1
    and (v_rogue_quest->>'target')::integer=10,
    'Existing Rogue Run battle wins are included in the lifetime milestone';
  assert v_complex_quest->'rewards'=v_reference_quest->'rewards'
    and v_rogue_quest->'rewards'=v_reference_quest->'rewards',
    'New lifetime wins use the unchanged existing milestone rewards';

  insert into auth.users(id,email,raw_user_meta_data)
  values
    (v_user,'complex-rogue-lifetime-'||v_user||'@test.invalid','{"username":"ComplexRogueWinsQA"}'),
    (v_opponent,'complex-rogue-opponent-'||v_opponent||'@test.invalid','{"username":"ComplexRogueOpponentQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  perform set_config('request.jwt.claim.sub',v_opponent::text,true);
  perform public.initialize_profile();
  perform set_config('request.jwt.claim.sub',v_user::text,true);

  insert into public.bf_complex_decks(id,owner_id,name,card_ids)
  values
    (v_host_deck,v_user,'Complex milestone host deck',array(select gen_random_uuid() from generate_series(1,16))),
    (v_guest_deck,v_opponent,'Complex milestone guest deck',array(select gen_random_uuid() from generate_series(1,16)));

  insert into public.bf_complex_matches(
    id,room_code,host_user_id,guest_user_id,host_deck_id,guest_deck_id,
    status,state,winner_user_id,guest_is_bot
  ) values(
    v_complex_match,upper(left(replace(v_complex_match::text,'-',''),12)),
    v_user,v_opponent,v_host_deck,v_guest_deck,'complete','{}'::jsonb,v_user,false
  );
  perform public.bf_complex_settle_completed_match(v_complex_match,v_user);
  assert (select count(*)=1 from public.bf_quest_events
    where user_id=v_user and event_kind='minigame_win' and dimension='complex:match'
      and event_key='complex-mode-win:'||v_complex_match::text),
    'A completed human Complex match adds one lifetime win';
  perform public.bf_complex_settle_completed_match(v_complex_match,v_user);
  assert (select count(*)=1 from public.bf_quest_events
    where user_id=v_user and event_kind='minigame_win' and dimension='complex:match'
      and event_key='complex-mode-win:'||v_complex_match::text),
    'Retrying Complex settlement does not add a duplicate win';

  insert into public.bf_complex_matches(
    id,room_code,host_user_id,host_deck_id,status,state,winner_user_id,guest_is_bot
  ) values(
    v_bot_match,upper(left(replace(v_bot_match::text,'-',''),12)),
    v_user,v_host_deck,'complete','{}'::jsonb,v_user,true
  );
  perform public.bf_complex_match_bot_settle(v_bot_match,false);
  perform public.bf_complex_match_bot_settle(v_bot_match,false);
  assert (select count(*)=2 from public.bf_quest_events
    where user_id=v_user and event_kind='minigame_win' and dimension='complex:match'),
    'The verified bot completion path adds exactly one separate Complex win';
  select q.item into v_quest
  from jsonb_array_elements(public.bf_quest_state()) q(item)
  where q.item->>'id'='wins:complex:match';
  assert (v_quest->>'progress')::integer=2 and (v_quest->>'target')::integer=10,
    'Complex lifetime quest progress reflects distinct settled wins';

  insert into public.bf_complex_roguelite_runs(id,user_id,status,level,bonus_lives)
  values(v_run,v_user,'active',1,1);
  insert into public.bf_complex_matches(
    id,room_code,host_user_id,host_deck_id,status,state,guest_is_bot,
    roguelite_run_id,roguelite_opponent_name
  ) values(
    v_loss_match,upper(left(replace(v_loss_match::text,'-',''),12)),
    v_user,v_host_deck,'complete',
    jsonb_build_object(
      'winnerUserId','00000000-0000-4000-8000-000000000001',
      'result',jsonb_build_object('laneTotals','{}'::jsonb)
    ),true,v_run,'Retry fixture'
  );
  insert into public.bf_complex_roguelite_battles(
    run_id,match_id,level,opponent_name,opponent_deck,status
  ) values(v_run,v_loss_match,1,'Retry fixture','{}'::jsonb,'playing')
  returning id into v_battle;
  update public.bf_complex_matches set roguelite_battle_id=v_battle where id=v_loss_match;
  perform public.bf_roguelite_settle_match(v_loss_match);
  assert (select count(*)=0 from public.bf_quest_events
    where user_id=v_user and event_kind='minigame_win' and dimension='rogue_run:battle'),
    'A lost Roguelite battle does not count as a win';

  insert into public.bf_complex_matches(
    id,room_code,host_user_id,host_deck_id,status,state,winner_user_id,guest_is_bot,
    roguelite_run_id,roguelite_opponent_name
  ) values(
    v_retry_match,upper(left(replace(v_retry_match::text,'-',''),12)),
    v_user,v_host_deck,'complete',
    jsonb_build_object(
      'winnerUserId',v_user::text,
      'result',jsonb_build_object('laneTotals','{}'::jsonb)
    ),v_user,true,v_run,'Retry fixture'
  );
  update public.bf_complex_roguelite_runs set status='active',bonus_lives=0 where id=v_run;
  update public.bf_complex_roguelite_battles
  set status='prepared',match_id=null,settled_at=null,retry_count=retry_count+1
  where id=v_battle;
  update public.bf_complex_roguelite_battles
  set status='playing',match_id=v_retry_match
  where id=v_battle;
  update public.bf_complex_matches set roguelite_battle_id=v_battle where id=v_retry_match;
  perform setseed(0);
  perform public.bf_roguelite_settle_match(v_retry_match);
  assert (select count(*)=1 from public.bf_quest_events
    where user_id=v_user and event_kind='minigame_win' and dimension='rogue_run:battle'
      and event_key='rogue-run-battle-win:'||v_battle::text),
    'A successful retry adds one Rogue Run win for the battle';
  perform public.bf_roguelite_settle_match(v_retry_match);
  perform public.bf_roguelite_settle_match(v_loss_match);
  assert (select count(*)=1 from public.bf_quest_events
    where user_id=v_user and event_kind='minigame_win' and dimension='rogue_run:battle'),
    'Reconnects and duplicate settlement calls do not add another Rogue Run win';
  select q.item into v_quest
  from jsonb_array_elements(public.bf_quest_state()) q(item)
  where q.item->>'id'='wins:rogue_run:battle';
  assert (v_quest->>'progress')::integer=1 and (v_quest->>'target')::integer=10,
    'Rogue Run lifetime quest progress reflects the final settled retry once';

  for v_milestone_index in 1..8 loop
    perform public.bf_quest_record_event(
      v_user,'complex-milestone-claim-fixture:'||v_milestone_index::text,
      'minigame_win','complex:match',1,clock_timestamp()
    );
  end loop;
  select q.item into v_quest
  from jsonb_array_elements(public.bf_quest_state()) q(item)
  where q.item->>'id'='wins:complex:match';
  assert (v_quest->>'progress')::integer=10
    and (v_quest->>'target')::integer=10
    and (v_quest->>'completed')::boolean,
    'Ten Complex wins complete the first lifetime milestone';
  v_claim:=public.bf_quest_claim('wins:complex:match','lifetime');
  assert (v_claim->>'coins')::integer=500 and (v_claim->>'account_xp')::integer=500,
    'Complex Mode claims receive the unchanged lifetime milestone reward';

  for v_milestone_index in 1..9 loop
    perform public.bf_quest_record_event(
      v_user,'rogue-run-milestone-claim-fixture:'||v_milestone_index::text,
      'minigame_win','rogue_run:battle',1,clock_timestamp()
    );
  end loop;
  select q.item into v_quest
  from jsonb_array_elements(public.bf_quest_state()) q(item)
  where q.item->>'id'='wins:rogue_run:battle';
  assert (v_quest->>'progress')::integer=10
    and (v_quest->>'target')::integer=10
    and (v_quest->>'completed')::boolean,
    'Ten Rogue Run wins complete the first lifetime milestone';
  v_claim:=public.bf_quest_claim('wins:rogue_run:battle','lifetime');
  assert (v_claim->>'coins')::integer=500 and (v_claim->>'account_xp')::integer=500,
    'Rogue Run claims receive the unchanged lifetime milestone reward';

  raise notice 'PASS: Complex Mode and Rogue Run milestones backfill prior wins and count verified settlements once across bot, retry, and duplicate paths.';
end
$test$;
rollback;
