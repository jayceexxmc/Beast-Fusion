-- Isolated PostgreSQL only: real production functions, fixtures rolled back.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database()<>'beast_fusion_test' then raise exception 'Disposable test database required'; end if;
end $$;
do $test$
declare u uuid:='00000000-0000-0000-0000-00000000000e'; d public.decks; ids uuid[];
  m public.matches; deck jsonb; hand jsonb; before_log jsonb; result jsonb; repeated jsonb; choice jsonb; part jsonb;
  md text; difficulty text; t integer; v_seat integer; denied boolean; picked uuid; future_id uuid; xp integer;
  state jsonb; room uuid; mid uuid; v_slot integer; v_balance bigint;
begin
  insert into auth.users(id,email,raw_user_meta_data) values(u,'draws@game.test','{"username":"DrawRanger"}');
  perform set_config('request.jwt.claim.sub',u::text,true);
  select array_agg(id order by id) into ids from public.cards where owner_id=u;
  d:=public.save_deck('Draw rules',ids,null);
  assert public.bf_dealt_count(5,1)=5 and public.bf_dealt_count(5,6)=10
    and public.bf_dealt_count(5,7)=10 and public.bf_dealt_count(12,2)=12;
  foreach md in array array['1v1','2v2','battle-royale'] loop
    foreach difficulty in array array['easy','normal','hard'] loop
      m:=public.start_match(md,difficulty,d.id,null);
      assert m.starting_hand_size=5;
      deck:=m.deck_snapshot->'participants'->0->'deck';
      assert jsonb_array_length(deck)=12;
      assert (select count(distinct c->>'slot') from jsonb_array_elements(deck) c)=12;
      for t in 1..6 loop
        select * into m from public.matches where id=m.id;
        before_log:=m.turn_log;
        hand:=public.bf_solo_hand(deck,before_log,0,t,5);
        assert jsonb_array_length(hand)=5, 'Each turn must begin with five legal cards';
        assert 12-public.bf_dealt_count(5,t)=8-t;
        future_id:=(deck->public.bf_dealt_count(5,t)->>'id')::uuid;
        denied:=false;
        begin perform public.play_match_turn(m.id,future_id,'[]',t);
        exception when others then denied:=true; end;
        assert denied, 'Undealt solo cards must be rejected';
        picked:=(hand->0->>'id')::uuid;
        result:=public.play_match_turn(m.id,picked,'[]',t);
        repeated:=public.play_match_turn(m.id,picked,'[]',t);
        assert repeated=result, 'Lost-response retries must be idempotent';
        assert (select current_turn=t and jsonb_array_length(turn_log)=t from public.matches where id=m.id);
        denied:=false;
        begin perform public.play_match_turn(m.id,picked,'[]',t+1);
        exception when others then denied:=true; end;
        assert denied, 'Discarded copies and invalid turns must be rejected';
        for choice in select c from jsonb_array_elements(result->'choices') c loop
          v_seat:=(choice->>'seat')::integer;
          select p into part from jsonb_array_elements(m.deck_snapshot->'participants') p where (p->>'seat')::integer=v_seat;
          assert exists(select 1 from jsonb_array_elements(public.bf_solo_hand(part->'deck',before_log,v_seat,t,5)) c
            where c->>'id'=choice->>'card_id'), 'Bots must choose only drawn cards';
        end loop;
      end loop;
      select * into m from public.matches where id=m.id;
      assert jsonb_array_length(public.bf_solo_hand(deck,m.turn_log,0,6,5))=4;
      assert 12-public.bf_dealt_count(5,6)=2, 'Four hand cards plus two undealt cards remain unused';
      select total_xp into xp from public.profiles where id=u;
      perform public.finish_match(m.id);
      select balance into v_balance from public.bf_wallets where user_id=u;
      perform public.finish_match(m.id);
      assert (select total_xp>xp from public.profiles where id=u);
      assert (select w.balance=v_balance from public.bf_wallets w where user_id=u);
    end loop;
  end loop;
  -- Twelve physical copies of one ID: retries consume none, each turn one.
  update public.cards set copies=12 where id=ids[1];
  d:=public.save_deck('Drawn physical copies',array_fill(ids[1],array[12]),null);
  m:=public.start_match('1v1','hard',d.id,null);
  for t in 1..6 loop
    result:=public.play_match_turn(m.id,ids[1],'[]',t);
    assert public.play_match_turn(m.id,ids[1],'[]',t)=result;
  end loop;
  select * into m from public.matches where id=m.id;
  assert m.current_turn=6 and jsonb_array_length(m.turn_log)=6;
  assert jsonb_array_length(public.bf_solo_hand(m.deck_snapshot->'participants'->0->'deck',m.turn_log,0,6,5))=4;
  perform public.finish_match(m.id);
  d:=public.save_deck('Draw rules',ids,null);
  -- Online legal hands, hidden undealt cards, bots and timeout fallback.
  foreach md in array array['1v1','2v2','battle-royale'] loop
    foreach difficulty in array array['easy','normal','hard'] loop
      state:=public.bf_online_action('create_room',jsonb_build_object('mode',md,'difficulty',difficulty,'deck_id',d.id,'auto_fill',false));
      room:=(state->'room'->>'id')::uuid;
      state:=public.bf_online_action('start_with_bots',jsonb_build_object('room_id',room));
      mid:=(state->'match'->>'id')::uuid;
      assert (state->'match'->>'starting_hand_size')::integer=5;
      for t in 1..6 loop
        state:=public.bf_online_state(room);
        assert jsonb_array_length(state->'self'->'hand')=5;
        assert (state->'self'->>'draw_pile_count')::integer=8-t;
        assert not exists(select 1 from jsonb_array_elements(state->'seats') s where s ? 'deck' or s ? 'hand' or s ? 'submitted_slot');
        assert state=public.bf_online_state(room) or state->'self'=public.bf_online_state(room)->'self';
        denied:=false;
        begin perform public.bf_online_action('submit',jsonb_build_object('room_id',room,'turn',t,'slot',public.bf_dealt_count(5,t)));
        exception when others then denied:=true; end;
        assert denied, 'Online undealt slot must be rejected';
        if t=3 then
          -- Native fixture clock only; no browser can move this deadline.
          update public.bf_matches set deadline=clock_timestamp()-interval '1 second' where id=mid;
        else
          v_slot:=(state->'self'->'hand'->0->>'slot')::integer;
          state:=public.bf_online_action('submit',jsonb_build_object('room_id',room,'turn',t,'slot',v_slot));
          assert (state->'self'->>'submitted_slot')::integer=v_slot;
          perform public.bf_online_action('submit',jsonb_build_object('room_id',room,'turn',t,'slot',v_slot));
        end if;
        perform public.bf_worker_tick();
        assert (select count(*) from public.bf_turns where match_id=mid and turn=t)=1;
        assert not exists(select 1 from public.bf_submissions where match_id=mid and turn=t and slot>=public.bf_dealt_count(5,t));
        state:=public.bf_online_state(room);
        assert jsonb_array_length(state->'self'->'hand')=4;
        if t<6 then
          update public.bf_matches set reveal_until=clock_timestamp()-interval '1 second' where id=mid;
          perform public.bf_worker_tick();
        end if;
      end loop;
      assert (select count(distinct slot) from public.bf_submissions where match_id=mid and seat=0)=6;
      assert (select count(*) from public.bf_rewards where match_id=mid)=1;
      select balance into v_balance from public.bf_wallets where user_id=u;
      perform public.bf_reward(mid);
      assert (select w.balance=v_balance from public.bf_wallets w where user_id=u);
    end loop;
  end loop;
  assert not has_function_privilege('authenticated','public.bf_shuffle_deck(jsonb)','execute');
  assert not has_function_privilege('authenticated','public.bf_solo_hand(jsonb,jsonb,integer,integer,integer)','execute');
  raise notice 'PASS draw rules: all modes/difficulties, five-card hands, five draws, undealt rejection, legal bots, timeouts, physical copies, replay/rewards once, private helpers.';
end $test$;
rollback;
