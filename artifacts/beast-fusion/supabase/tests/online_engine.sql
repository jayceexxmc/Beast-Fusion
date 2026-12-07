-- Runs with psql against the isolated local test database after both migrations.
-- Uses synthetic accounts and rolls back every fixture. Never needs live secrets.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database()<>'beast_fusion_test' then raise exception 'Use the isolated beast_fusion_test database'; end if;
end $$;
do $test$
declare
  users uuid[]; decks uuid[]:='{}'; cards uuid[]; d public.decks; st jsonb; other jsonb;
  rid uuid; mid uuid; code text; token text; i integer; j integer; k integer; n integer; xp integer;
  md text; diff text; scenario text; outcome text; expected integer; powers integer[];
  denied boolean; old_power integer; art text; v_scores integer[]; p public.profiles; solo public.matches;
begin
  assert public.level_for_xp(0)=1 and public.level_for_xp(99)=1 and public.level_for_xp(100)=2;
  assert public.level_for_xp(249)=2 and public.level_for_xp(250)=3 and public.level_for_xp(450)=4;
  assert public.bf_score('[{"seat":0,"element":"Air","power":0},{"seat":1,"element":"Water","power":0},{"seat":2,"element":"Earth","power":10},{"seat":3,"element":"Air","power":4}]',
    '{"biome":"Water","rank":"Lowest"}')=array[1,2,0,0];
  assert public.bf_score('[{"seat":0,"element":"Air","power":10},{"seat":1,"element":"Air","power":10}]',
    '{"biome":"Air","rank":"Highest"}')=array[2,2];
  raise notice 'PASS: Power 0, biome/objective points, all-power ties, and level thresholds';
  for i in 1..5 loop
    users:=array_append(users,('00000000-0000-0000-0000-00000000000'||i)::uuid);
    insert into auth.users(id,email,raw_user_meta_data) values(users[i],'ranger'||i||'@game.test',jsonb_build_object('username','TestRanger'||i));
    perform set_config('request.jwt.claim.sub',users[i]::text,true);
    select array_agg(id order by id) into cards from public.cards where owner_id=users[i];
    assert cardinality(cards)=12;
    d:=public.save_deck('Test deck',cards,null); decks:=array_append(decks,d.id);
  end loop;
  perform set_config('request.jwt.claim.sub',users[1]::text,true);
  denied:=false;
  begin perform public.save_deck('Invalid',cards[1:11],null); exception when others then denied:=true; end;
  assert denied;
  denied:=false;
  begin perform public.save_deck('Unowned',cards,null); exception when others then denied:=true; end;
  assert denied;
  select dd.card_ids into cards from public.decks dd where dd.id=decks[1];
  denied:=false;
  begin perform public.save_deck('Excess copies',array_fill(cards[1],array[12]),null); exception when others then denied:=true; end;
  assert denied;
  art:=users[1]::text||'/test-art.webp';
  -- One private image reused across this owner's fixture cards. Shuffled decks
  -- must still keep it private until that owner actually reveals a card.
  update public.cards cc set image_path=art where cc.owner_id=users[1];
  st:=public.bf_online_action('create_room',jsonb_build_object('mode','2v2','difficulty','hard','deck_id',decks[1],'auto_fill',false));
  rid:=(st->'room'->>'id')::uuid; code:=st->'room'->>'code'; token:=st->'room'->>'invite_token';
  assert length(code)=16 and length(token)=64 and jsonb_array_length(st->'self'->'hand')=0;
  denied:=false;
  begin perform public.bf_online_action('create_room',jsonb_build_object('deck_id',decks[1])); exception when others then denied:=true; end;
  assert denied;
  perform set_config('request.jwt.claim.sub',users[5]::text,true);
  denied:=false;
  begin perform public.bf_online_state(rid); exception when others then denied:=true; end;
  assert denied;
  denied:=false;
  begin perform public.bf_online_action('join',jsonb_build_object('deck_id',decks[5],'code','NOT-A-CODE')); exception when others then denied:=true; end;
  assert denied;
  set local role authenticated;
  assert (select count(*) from public.bf_rooms where id=rid)=0;
  denied:=false;
  begin perform public.bf_worker_tick(); exception when insufficient_privilege then denied:=true; end;
  assert denied;
  denied:=false;
  begin perform total_xp from public.profiles where id=users[1]; update public.profiles set total_xp=999999 where id=users[5];
    exception when insufficient_privilege then denied:=true; end;
  assert denied;
  reset role;
  assert not has_table_privilege('authenticated','public.bf_submissions','select');
  assert not has_table_privilege('authenticated','public.bf_seats','select');
  assert not has_function_privilege('authenticated','public.bf_reward(uuid)','execute');
  assert not has_function_privilege('anon','public.bf_online_action(text,jsonb)','execute');
  for i in 2..4 loop
    perform set_config('request.jwt.claim.sub',users[i]::text,true);
    st:=public.bf_online_action('join',jsonb_build_object('deck_id',decks[i],
      case when i=3 then 'token' else 'code' end,case when i=3 then token else lower(code) end));
    assert st->'room'->>'invite_token' is null;
    assert not public.bf_can_read_art(art);
  end loop;
  perform set_config('request.jwt.claim.sub',users[5]::text,true);
  denied:=false;
  begin perform public.bf_online_action('join',jsonb_build_object('deck_id',decks[5],'code',code)); exception when others then denied:=true; end;
  assert denied;
  perform set_config('request.jwt.claim.sub',users[2]::text,true);
  denied:=false;
  begin perform public.bf_online_action('start',jsonb_build_object('room_id',rid)); exception when others then denied:=true; end;
  assert denied;
  perform set_config('request.jwt.claim.sub',users[4]::text,true);
  perform public.bf_online_action('leave',jsonb_build_object('room_id',rid));
  assert public.bf_online_state() is null;
  perform public.bf_online_action('join',jsonb_build_object('deck_id',decks[4],'token',token));
  perform set_config('request.jwt.claim.sub',users[1]::text,true);
  perform public.bf_online_action('remove',jsonb_build_object('room_id',rid,'seat',3));
  assert not exists(select 1 from public.bf_activity where user_id=users[4]);
  perform set_config('request.jwt.claim.sub',users[4]::text,true);
  perform public.bf_online_action('join',jsonb_build_object('deck_id',decks[4],'code',code));
  perform set_config('request.jwt.claim.sub',users[1]::text,true);
  st:=public.bf_online_action('start',jsonb_build_object('room_id',rid)); mid:=(st->'match'->>'id')::uuid;
  denied:=false;
  begin perform public.start_match('1v1','normal',decks[1],public.bf_check_schedule(null)); exception when others then denied:=true; end;
  assert denied;
  old_power:=(st->'self'->'hand'->0->>'power')::integer;
  update public.cards cc set power=mod(old_power+1,11) where cc.id=cards[1];
  st:=public.bf_online_state(rid);
  assert (st->'self'->'hand'->0->>'power')::integer=old_power;
  assert not exists(select 1 from jsonb_array_elements(st->'seats') x where x?'deck' or x?'hand');
  st:=public.bf_online_action('submit',jsonb_build_object('room_id',rid,'turn',1,'slot',0));
  st:=public.bf_online_action('submit',jsonb_build_object('room_id',rid,'turn',1,'slot',0));
  assert st->'match'->'last_reveal'='null'::jsonb;
  denied:=false;
  begin perform public.bf_online_action('submit',jsonb_build_object('room_id',rid,'turn',1,'slot',1)); exception when others then denied:=true; end;
  assert denied;
  denied:=false;
  begin perform public.bf_online_action('submit',jsonb_build_object('room_id',rid,'slot',1)); exception when others then denied:=true; end;
  assert denied;
  perform set_config('request.jwt.claim.sub',users[2]::text,true);
  other:=public.bf_online_state(rid);
  assert other->'self'->>'submitted'='false' and other->'match'->'last_reveal'='null'::jsonb;
  assert not public.bf_can_read_art(art);
  update public.bf_matches set deadline=clock_timestamp()-interval '1 second' where id=mid;
  perform public.bf_worker_tick();
  assert (select count(*) from public.bf_submissions where match_id=mid and turn=1 and slot=0)=4;
  assert public.bf_can_read_art(art);
  for j in 2..6 loop
    update public.bf_matches set reveal_until=clock_timestamp()-interval '1 second' where id=mid;
    perform public.bf_worker_tick();
    for i in 1..4 loop
      perform set_config('request.jwt.claim.sub',users[i]::text,true);
      if j=2 and i=1 then
        denied:=false;
        begin perform public.bf_online_action('submit',jsonb_build_object('room_id',rid,'turn',j,'slot',0)); exception when others then denied:=true; end;
        assert denied;
      end if;
      st:=public.bf_online_action('submit',jsonb_build_object('room_id',rid,'turn',j,'slot',j-1));
    end loop;
  end loop;
  assert st->'room'->>'status'='completed' and jsonb_array_length(st->'self'->'hand')=4
    and (st->'self'->>'draw_pile_count')::integer=2;
  assert (select count(*) from public.bf_turns where match_id=mid)=6;
  assert (select count(*) from public.bf_submissions where match_id=mid)=24;
  assert (select count(*) from public.bf_rewards where match_id=mid)=4;
  select sum(total_xp) into xp from public.profiles where id=any(users);
  perform public.bf_reward(mid); perform public.bf_worker_tick(); perform public.bf_worker_tick();
  assert (select sum(total_xp) from public.profiles where id=any(users))=xp;
  assert (select bool_and(matches_played=1) from public.profiles where id=any(users[1:4]));
  assert jsonb_array_length(public.bf_online_history())=1;
  perform set_config('request.jwt.claim.sub',users[5]::text,true);
  assert not public.bf_can_read_art(art);
  raise notice 'PASS: private codes/invites/full rooms/kicks/leave, membership RLS, hidden choices, duplicate actions, snapshots, six turns, discards, timeouts, exactly-once rewards';

  -- Real engine simulations: every mode x every bot difficulty, all six turns.
  perform set_config('request.jwt.claim.sub',users[1]::text,true);
  foreach md in array array['1v1','2v2','battle-royale'] loop
    foreach diff in array array['easy','normal','hard'] loop
      st:=public.bf_online_action('create_room',jsonb_build_object('mode',md,'difficulty',diff,'deck_id',decks[1],'auto_fill',false));
      rid:=(st->'room'->>'id')::uuid;
      st:=public.bf_online_action('start_with_bots',jsonb_build_object('room_id',rid));
      mid:=(st->'match'->>'id')::uuid; n:=public.bf_capacity(md);
      assert jsonb_array_length(st->'seats')=n;
      assert (select count(distinct username) from public.bf_seats where room_id=rid)=n;
      assert (select bool_and(user_id is null and is_bot) from public.bf_seats where room_id=rid and seat>0);
      for j in 1..6 loop
        update public.bf_matches set deadline=clock_timestamp()-interval '1 second' where id=mid;
        perform public.bf_worker_tick();
        assert (select count(*) from public.bf_turns where match_id=mid)=j;
        if j<6 then
          update public.bf_matches set reveal_until=clock_timestamp()-interval '1 second' where id=mid;
          perform public.bf_worker_tick();
        end if;
      end loop;
      assert (select count(*) from public.bf_submissions where match_id=mid)=6*n;
      assert not exists(select 1 from public.bf_submissions where match_id=mid group by seat having count(distinct slot)<>6);
      assert (select count(*) from public.bf_rewards where match_id=mid)=1;
      assert jsonb_array_length(public.bf_online_state(rid)->'self'->'hand')=4;
    end loop;
  end loop;
  raise notice 'PASS: all three modes x all three difficulties; legal bot decks, unique names, no reused cards, no bot XP';

  -- Every reward case, including a tie with a bot, uses the existing XP rules.
  foreach md in array array['1v1','2v2','battle-royale'] loop
    foreach scenario in array array['win','loss','draw'] loop
      st:=public.bf_online_action('create_room',jsonb_build_object('mode',md,'deck_id',decks[1],'auto_fill',false));
      rid:=(st->'room'->>'id')::uuid;
      st:=public.bf_online_action('start_with_bots',jsonb_build_object('room_id',rid)); mid:=(st->'match'->>'id')::uuid;
      v_scores:=case when md='1v1' then
        case scenario when 'win' then array[12,0] when 'loss' then array[0,12] else array[6,6] end
        else case scenario when 'win' then array[12,0,0,0] when 'loss' then array[0,12,0,0] else array[6,6,6,6] end end;
      update public.bf_matches set turn=6,state='completed',scores=v_scores,completed_at=now() where id=mid;
      perform public.bf_reward(mid);
      expected:=case when scenario='draw' then 70 when scenario='loss' then 40 when md='battle-royale' then 120 else 100 end;
      assert (select w.xp=expected and w.outcome=scenario from public.bf_rewards w where match_id=mid and user_id=users[1]);
      select total_xp into xp from public.profiles where id=users[1];
      perform public.bf_reward(mid);
      assert (select total_xp from public.profiles where id=users[1])=xp;
    end loop;
  end loop;
  raise notice 'PASS: all nine mode/result XP cases and duplicate reward prevention';

  -- Quick Match combines actual accounts and starts immediately when full.
  st:=public.bf_online_action('quick_match',jsonb_build_object('mode','1v1','deck_id',decks[1]));
  rid:=(st->'room'->>'id')::uuid;
  other:=public.bf_online_action('quick_match',jsonb_build_object('mode','1v1','deck_id',decks[1]));
  assert (other->'room'->>'id')::uuid=rid;
  perform set_config('request.jwt.claim.sub',users[2]::text,true);
  st:=public.bf_online_action('quick_match',jsonb_build_object('mode','1v1','deck_id',decks[2]));
  assert (st->'room'->>'id')::uuid=rid and st->'room'->>'status'='active';
  assert not exists(select 1 from public.bf_seats where room_id=rid and is_bot);
  assert not exists(select 1 from public.bf_queue where room_id=rid);
  -- Finish it with timeout choices, preserving both human rewards.
  mid:=(st->'match'->>'id')::uuid;
  for j in 1..6 loop
    update public.bf_matches set deadline=clock_timestamp()-interval '1 second' where id=mid;
    perform public.bf_worker_tick();
    if j<6 then update public.bf_matches set reveal_until=clock_timestamp()-interval '1 second' where id=mid; perform public.bf_worker_tick(); end if;
  end loop;
  assert (select count(*) from public.bf_rewards where match_id=mid)=2;
  perform set_config('request.jwt.claim.sub',users[1]::text,true);
  st:=public.bf_online_action('quick_match',jsonb_build_object('mode','2v2','deck_id',decks[1]));
  rid:=(st->'room'->>'id')::uuid;
  perform public.bf_online_action('leave',jsonb_build_object('room_id',rid));
  assert not exists(select 1 from public.bf_activity where user_id=users[1]);
  st:=public.bf_online_action('quick_match',jsonb_build_object('mode','2v2','deck_id',decks[1]));
  rid:=(st->'room'->>'id')::uuid;
  update public.bf_rooms set fill_at=clock_timestamp()-interval '1 second' where id=rid;
  perform public.bf_worker_tick();
  assert (select status from public.bf_rooms where id=rid)='active';
  assert (select count(*) from public.bf_seats where room_id=rid and is_bot)=3;
  -- Disconnect grace expires, then a reconnect restores the same authenticated seat.
  update public.bf_seats set last_seen=clock_timestamp()-interval '10 minutes' where room_id=rid and user_id=users[1];
  perform public.bf_worker_tick();
  assert (select bot_controlled from public.bf_seats where room_id=rid and user_id=users[1]);
  st:=public.bf_online_action('heartbeat',jsonb_build_object('room_id',rid));
  assert st->'self'->>'bot_controlled'='false';
  assert exists(select 1 from public.bf_events where room_id=rid and message like '%reconnected%');
  mid:=(st->'match'->>'id')::uuid;
  -- Close test activity administratively so subsequent independent fixtures can run.
  delete from public.bf_activity where room_id=rid;
  update public.bf_rooms set status='closed' where id=rid;
  update public.bf_matches set state='completed' where id=mid;
  st:=public.bf_online_action('create_room',jsonb_build_object('mode','2v2','deck_id',decks[1],'auto_fill',false));
  rid:=(st->'room'->>'id')::uuid; token:=st->'room'->>'invite_token';
  perform set_config('request.jwt.claim.sub',users[2]::text,true);
  perform public.bf_online_action('join',jsonb_build_object('deck_id',decks[2],'token',token));
  update public.bf_seats set last_seen=clock_timestamp()-interval '10 minutes' where room_id=rid and user_id=users[1];
  perform public.bf_worker_tick();
  st:=public.bf_online_state(rid);
  assert (st->'room'->>'host_id')::uuid=users[2];
  perform public.bf_online_action('close',jsonb_build_object('room_id',rid));
  assert not exists(select 1 from public.bf_activity where room_id=rid);
  perform set_config('request.jwt.claim.sub',users[1]::text,true);
  denied:=false;
  begin perform public.bf_online_action('join',jsonb_build_object('deck_id',decks[1],'token',token)); exception when others then denied:=true; end;
  assert denied;
  raise notice 'PASS: real-account matchmaking, cancellation, automatic bot filling, grace takeover/reconnect, host transfer, closed invite rejection';
  -- Regression checks for the preserved original solo RPCs in all three modes.
  select dd.card_ids into cards from public.decks dd where dd.id=decks[1];
  foreach md in array array['1v1','2v2','battle-royale'] loop
    foreach diff in array array['easy','normal','hard'] loop
    solo:=public.start_match(md,diff,decks[1],public.bf_check_schedule(null));
    assert (select count(distinct part->>'name') from jsonb_array_elements(solo.deck_snapshot->'participants') part)=public.bf_capacity(md);
    denied:=false;
    begin perform public.bf_online_action('create_room',jsonb_build_object('deck_id',decks[1])); exception when others then denied:=true; end;
    assert denied;
    denied:=false;
    begin perform public.start_match(md,'normal',decks[1],public.bf_check_schedule(null)); exception when others then denied:=true; end;
    assert denied;
    for j in 1..6 loop
      other:='[]';
      for i in 1..public.bf_capacity(md)-1 loop
        other:=other||jsonb_build_array(jsonb_build_object('seat',i,'card_id',cards[j]));
      end loop;
      -- A forged browser bot choice is ignored; all bot decisions are server-owned.
      st:=public.play_match_turn(solo.id,
        (public.bf_solo_hand(solo.deck_snapshot->'participants'->0->'deck',
          (select turn_log from public.matches where id=solo.id),0,j,solo.starting_hand_size)->0->>'id')::uuid,
        '[{"seat":99,"card_id":"ffffffff-ffff-ffff-ffff-ffffffffffff"}]');
      assert (st->>'turn')::integer=j;
      assert jsonb_array_length(st->'choices')=public.bf_capacity(md);
      select jsonb_agg(card||jsonb_build_object('seat',(choice->>'seat')::integer)) into other
        from jsonb_array_elements(st->'choices') choice cross join lateral jsonb_array_elements(
          (select part->'deck' from jsonb_array_elements(solo.deck_snapshot->'participants') part where part->>'seat'=choice->>'seat')) card
        where card->>'id'=choice->>'card_id';
      assert st->'points'=to_jsonb(public.bf_score(other,solo.schedule->(j-1)));
    end loop;
    select total_xp into xp from public.profiles where id=users[1];
    perform public.finish_match(solo.id);
    select * into solo from public.matches where id=solo.id;
    expected:=case solo.outcome when 'draw' then 70 when 'win' then case md when 'battle-royale' then 120 else 100 end else 40 end;
    perform public.finish_match(solo.id);
    assert (select total_xp from public.profiles where id=users[1])=xp+expected;
    end loop;
  end loop;
  assert not has_function_privilege('authenticated','public.bf_solo_start(text,text,uuid,jsonb)','execute');
  -- Multiple owned copies are physical instances, not unlimited reusable IDs.
  perform set_config('request.jwt.claim.sub',users[5]::text,true);
  select dd.card_ids into cards from public.decks dd where dd.id=decks[5];
  update public.cards set copies=2 where owner_id=users[5];
  d:=public.save_deck('Physical copies',cards[1:6]||cards[1:6],null);
  solo:=public.start_match('1v1','hard',d.id,null);
  -- Legacy full-hand physical-copy fixture; new dealt-copy rules have their
  -- own adversarial and all-mode tests in draw_hands.sql.
  update public.matches set starting_hand_size=12 where id=solo.id;
  for j in 1..6 loop
    if j=3 then
      denied:=false;
      begin perform public.play_match_turn(solo.id,cards[1],'[]'); exception when others then denied:=true; end;
      assert denied;
    end if;
    st:=public.play_match_turn(solo.id,cards[(j+1)/2],'[]');
    assert (st->>'turn')::integer=j;
  end loop;
  perform public.finish_match(solo.id);
  raise notice 'PASS: existing solo modes, six-turn scoring and once-only rewards remain compatible';
end $test$;
rollback;
