begin;
set local statement_timeout='120s';
set local lock_timeout='5s';
set local bf.golden_roll_suppressed='on';
-- These settlement RPCs run on behalf of multiple accounts on the API server.
set local "request.jwt.claim.role"='service_role';

create or replace function public.bf_user_reward_bonus_active(p_uid uuid,p_at timestamptz)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce(current_setting('bf.test_flat_bonus_weekend',true),'false')::boolean
$$;

do $test$
declare
  v_host uuid:=gen_random_uuid(); v_guest uuid:=gen_random_uuid();
  v_room uuid; v_match uuid; v_code text; v_game text; v_version integer;
  v_state jsonb; v_result jsonb; v_payout jsonb;
  v_weekend boolean; v_forfeit boolean; v_humans integer; v_factor integer;
  v_expected integer; v_bonus integer; v_before bigint; v_events bigint;
  v_deck jsonb; v_base integer; v_loss integer; v_count integer:=0;
begin
  insert into auth.users(id,email,raw_user_meta_data) values
    (v_host,v_host::text||'@flat-bonus.test',jsonb_build_object('username','FlatHost'||left(v_host::text,8))),
    (v_guest,v_guest::text||'@flat-bonus.test',jsonb_build_object('username','FlatGuest'||left(v_guest::text,8)));
  insert into public.bf_wallets(user_id,balance) values(v_host,50000),(v_guest,50000)
    on conflict(user_id) do update set balance=excluded.balance;
  assert not has_function_privilege('authenticated',
    'public.bf_human_match_finish_coin_bonus(uuid,text,uuid,text,uuid[],boolean)','execute'),
    'Players cannot claim a bonus with client-provided identities';

  -- The helper preserves XP multipliers, suppresses all coin multipliers,
  -- and requires distinct original humans and a valid completed outcome.
  assert public.bf_human_match_positive_reward(v_host,array[v_host,v_guest],100)=200;
  assert public.bf_human_match_finish_coin_bonus(v_host,'test',gen_random_uuid(),'win',array[v_host],false)=0;
  assert public.bf_human_match_finish_coin_bonus(v_host,'test',gen_random_uuid(),'win',array[v_host,v_host],false)=0;
  assert public.bf_human_match_finish_coin_bonus(v_host,'test',gen_random_uuid(),'loss',array[v_host,v_guest],true)=0;
  v_match:=gen_random_uuid();
  perform set_config('bf.test_flat_bonus_weekend','true',true);
  assert public.bf_human_match_finish_coin_bonus(v_host,'test',v_match,'draw',array[v_host,v_guest],false)=100;
  select balance into v_before from public.bf_wallets where user_id=v_host;
  assert public.bf_human_match_finish_coin_bonus(v_host,'test',v_match,'draw',array[v_host,v_guest],false)=100;
  assert (select balance=v_before from public.bf_wallets where user_id=v_host);

  foreach v_game in array array['connect_four','chess','checkers','blackjack','youknow'] loop
    foreach v_weekend in array array[false,true] loop
      foreach v_forfeit in array array[false,true] loop
        for v_humans in 1..2 loop
          if v_humans=1 and v_game in('chess','checkers') then continue; end if;
          perform set_config('bf.test_flat_bonus_weekend',v_weekend::text,true);
          v_factor:=case when v_weekend then 2 else 1 end;
          update public.bf_wallets set balance=50000 where user_id in(v_host,v_guest);
          perform set_config('request.jwt.claim.sub',v_host::text,true);
          v_room:=public.bf_mini_lobby('create',jsonb_build_object(
            'game',v_game,'capacity',2,'mode','solo')
            ||case when v_game='youknow' then '{"coin_multiplier":30}'::jsonb else '{}'::jsonb end
            ||case when v_game='connect_four' then '{"connect_four_difficulty":"normal"}'::jsonb else '{}'::jsonb end);
          select code into v_code from public.bf_mini_rooms where id=v_room;
          if v_humans=2 then
            perform set_config('request.jwt.claim.sub',v_guest::text,true);
            perform public.bf_mini_lobby('join',jsonb_build_object('code',v_code)
              ||case when v_game='youknow' then '{"coin_multiplier":1}'::jsonb else '{}'::jsonb end);
            perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',v_room,'bet',100));
          end if;
          perform set_config('request.jwt.claim.sub',v_host::text,true);
          if v_humans=1 then
            perform public.bf_mini_lobby('fill_bots',jsonb_build_object('room_id',v_room));
          end if;
          perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',v_room,'bet',100));
          perform public.bf_mini_lobby('start',jsonb_build_object('room_id',v_room));
          -- Preserve original human identity during bot takeover.
          if v_humans=2 then
            update public.bf_mini_seats set control_bot=true where room_id=v_room and user_id=v_guest;
          end if;
          if v_forfeit then
            update public.bf_mini_seats set forfeited=true where room_id=v_room and user_id=v_host;
          end if;
          select balance into v_before from public.bf_wallets where user_id=v_host;
          select coalesce(sum(amount),0) into v_events from public.bf_coin_events where user_id=v_host;
          select version into v_version from public.bf_mini_rooms where id=v_room;
          v_state:=jsonb_build_object('game',v_game,
            'results',jsonb_build_array(
              jsonb_build_object('seat',0,'outcome',case when v_game='youknow' then 'loss' else 'win' end,'coins',0),
              jsonb_build_object('seat',1,'outcome',case when v_game='youknow' then 'win' else 'loss' end,'coins',0)));
          if v_game='youknow' then
            v_state:=v_state||jsonb_build_object('players','[
              {"seat":0,"hand":[{"value":"draw4"},{"value":"2"}]},
              {"seat":1,"hand":[]}]'::jsonb);
          end if;
          assert public.bf_mini_commit(v_room,v_version,v_state,v_host,gen_random_uuid());
          assert not public.bf_mini_commit(v_room,v_version,v_state,v_host,gen_random_uuid());
          select result into v_result from public.bf_mini_rooms r,
            jsonb_array_elements(r.state->'results') result where r.id=v_room and result->>'seat'='0';
          v_bonus:=case when v_humans=1 or v_forfeit then 0 when v_game='youknow' then 100 else 250 end;
          assert coalesce((v_result->>'human_match_coin_bonus')::integer,0)=v_bonus,
            'Wrong flat finish bonus for '||v_game;
          if not v_forfeit or v_game='youknow' then
            v_base:=case v_game
              when 'youknow' then -42*2*30
              when 'blackjack' then 200
              when 'connect_four' then (public.bf_connect_four_reward('normal','win')->>'coins')::integer
              else 20 end;
            v_expected:=case when v_base>0 then v_base*v_factor else v_base end+v_bonus;
            assert (v_result->>'coins')::integer=v_expected,
              'Wrong settled total for '||v_game||': '||(v_result->>'coins')||' expected '||v_expected;
          end if;
          assert (select balance=v_before+(select coalesce(sum(amount),0)-v_events
            from public.bf_coin_events where user_id=v_host)
            from public.bf_wallets where user_id=v_host), 'Wallet and ledger must agree';
          if v_humans=2 and not v_forfeit and v_game in('connect_four','youknow') then
            assert (select human_match_multiplier=2 and weekend_multiplier=v_factor
              from public.bf_mini_xp_rewards where room_id=v_room and user_id=v_host),
              'Human XP multiplier must stay in place';
          end if;
          if v_humans=2 then
            assert (select amount=case when v_game='youknow' then 250 else 100 end
              from public.bf_coin_events where user_id=v_guest
                and event_key='human-match-finish:'||v_game||':'||v_room::text),
              'Bot takeover keeps the original non-forfeiting human eligible';
          end if;
          v_count:=v_count+1;
        end loop;
      end loop;
    end loop;
  end loop;

  -- Arena: base/feat/streak coins are no longer multiplied by human count.
  perform set_config('bf.test_flat_bonus_weekend','true',true);
  select win,loss into v_base,v_loss from public.bf_economy_rules;
  select jsonb_agg(jsonb_build_object('slot',n)) into v_deck from generate_series(1,12) n;
  v_room:=gen_random_uuid(); v_match:=gen_random_uuid();
  insert into public.bf_rooms(id,kind,mode,host_id,difficulty,status,auto_fill,
    wait_seconds,turn_seconds,grace_seconds,schedule,fill_at)
    values(v_room,'private','1v1',v_host,'normal','active',false,30,60,30,'[]',clock_timestamp());
  insert into public.bf_seats(room_id,seat,user_id,username,is_bot,team,deck) values
    (v_room,0,v_host,'Flat host',false,0,v_deck),(v_room,1,v_guest,'Flat guest',false,1,v_deck);
  insert into public.bf_matches(id,room_id,turn,state,deadline,scores,completed_at)
    values(v_match,v_room,6,'completed',clock_timestamp(),array[10,5],clock_timestamp());
  perform public.bf_reward(v_match);
  assert (select human_match_coin_bonus=250 and xp=400 from public.bf_rewards where match_id=v_match and user_id=v_host);
  assert (select human_match_coin_bonus=100 and xp=160 from public.bf_rewards where match_id=v_match and user_id=v_guest);
  assert (select amount=(v_base+5)*2 from public.bf_coin_events where user_id=v_host and event_key='online:'||v_match);
  assert (select amount=v_loss*2 from public.bf_coin_events where user_id=v_guest and event_key='online:'||v_match);
  select balance into v_before from public.bf_wallets where user_id=v_host;
  perform public.bf_reward(v_match);
  assert (select balance=v_before from public.bf_wallets where user_id=v_host);

  -- Trophy Wars: a departing partner earns nothing; the remaining player
  -- still qualifies from the original human roster, including after takeover.
  perform set_config('bf.test_flat_bonus_weekend','false',true);
  v_match:=gen_random_uuid();
  insert into public.bf_trophy_wars_matches(id,user_id,request_id,state,co_op_status,co_op_user_id,co_op_left_user_id)
    values(v_match,v_host,gen_random_uuid(),'{}','bot',v_guest,v_guest);
  v_state:=jsonb_build_object('stats','{"south":{"knockouts":0,"base_hits":0}}'::jsonb,
    'player_stats',jsonb_build_object(v_host::text,'{"knockouts":0,"base_hits":0}'::jsonb,
      v_guest::text,'{"knockouts":0,"base_hits":0}'::jsonb),'pieces','[]'::jsonb);
  v_payout:=public.bf_trophy_wars_finish_coop(v_match,v_state,'south');
  assert exists(select 1 from public.bf_coin_events where user_id=v_host
    and event_key='human-match-finish:trophy_wars:'||v_match::text and amount=250);
  assert not exists(select 1 from public.bf_coin_events where user_id=v_guest
    and event_key='human-match-finish:trophy_wars:'||v_match::text);
  assert (select amount=250 from public.bf_coin_events where user_id=v_host
    and event_key='trophy-wars-coop:'||v_match::text||':'||v_host::text);
  select balance into v_before from public.bf_wallets where user_id=v_host;
  assert public.bf_trophy_wars_finish_coop(v_match,v_state,'south')=v_payout;
  assert (select balance=v_before from public.bf_wallets where user_id=v_host);
  raise notice 'PASS: % minigame scenarios, Arena, Trophy Wars, wallet/receipt agreement, flat caps, XP and retry safety',v_count;
end
$test$;
rollback;
