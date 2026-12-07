\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database() <> 'beast_fusion_test' then
    raise exception 'Disposable test database required';
  end if;
end $$;

do $test$
declare
  host_id uuid := gen_random_uuid();
  guest_id uuid := gen_random_uuid();
  bot_match_id uuid := gen_random_uuid();
  v_room uuid;
  room_code text;
  version_value integer;
  request_id uuid := gen_random_uuid();
  before_host_xp integer;
  before_guest_xp integer;
  before_host_balance bigint;
  before_guest_balance bigint;
  balance_after bigint;
  game_name text;
  base_result jsonb;
  host_base_result jsonb;
  match_state jsonb;
  settled_state jsonb;
  trophy_match_id uuid := gen_random_uuid();
  trophy_state jsonb;
  payout jsonb;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values
    (host_id,'multiplayer-reward-host-'||host_id||'@game.test',
      jsonb_build_object('username','MultiplayerHost'||left(host_id::text,8))),
    (guest_id,'multiplayer-reward-guest-'||guest_id||'@game.test',
      jsonb_build_object('username','MultiplayerGuest'||left(guest_id::text,8)));
  foreach bot_match_id in array array[host_id,guest_id] loop
    perform set_config('request.jwt.claim.sub',bot_match_id::text,true);
    perform public.initialize_profile();
  end loop;
  insert into public.bf_wallets(user_id,balance)
  values(host_id,50000),(guest_id,50000)
  on conflict(user_id) do update set balance=excluded.balance;

  create or replace function public.bf_is_double_reward_weekend(
    p_at timestamptz default clock_timestamp()
  )
  returns boolean
  language sql
  stable
  set search_path=pg_catalog,pg_temp
  as $weekend$
    select coalesce(current_setting('bf.test_weekend',true),'false')='true'
  $weekend$;

  -- Human identity is based on the original seats; a bot taking over one
  -- disconnected seat does not remove the multiplier for the active player.
  perform set_config('bf.test_weekend','true',true);
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  v_room:=public.bf_mini_lobby('create',
    '{"game":"connect_four","capacity":2,"connect_four_difficulty":"normal"}');
  select code into room_code from public.bf_mini_rooms where id=v_room;
  perform set_config('request.jwt.claim.sub',guest_id::text,true);
  perform public.bf_mini_lobby('join',jsonb_build_object('code',room_code));
  perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',v_room));
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',v_room));
  perform public.bf_mini_lobby('start',jsonb_build_object('room_id',v_room));
  update public.bf_mini_seats
  set control_bot=true,last_seen_at=clock_timestamp()-interval '1 hour'
  where bf_mini_seats.room_id=v_room and user_id=guest_id;
  select version into version_value from public.bf_mini_rooms where id=v_room;
  select total_xp into before_host_xp from public.profiles where id=host_id;
  select total_xp into before_guest_xp from public.profiles where id=guest_id;
  match_state:=jsonb_build_object(
    'game','connect_four',
    'results',jsonb_build_array(
      jsonb_build_object('seat',0,'outcome','win'),
      jsonb_build_object('seat',1,'outcome','loss')
    )
  );
  assert public.bf_mini_commit(v_room,version_value,match_state,host_id,request_id);
  assert not public.bf_mini_commit(v_room,version_value,match_state,host_id,request_id),
    'A result retry must not settle coins or XP twice';
  assert (select amount=200
      and details->>'human_match_multiplier'='2'
      and details->>'weekend_reward_multiplier'='2'
    from public.bf_coin_events
    where user_id=host_id and event_key='mini-result:'||v_room::text),
    'Human positive coins must double and stack with Double Weekend';
  assert (select amount=20
      and details->>'human_match_multiplier'='2'
      and details->>'weekend_reward_multiplier'='2'
    from public.bf_coin_events
    where user_id=guest_id and event_key='mini-result:'||v_room::text),
    'A losing human still receives the doubled positive minigame award';
  assert (select xp=400 and human_match_multiplier=2 and weekend_multiplier=2
    from public.bf_mini_xp_rewards reward where reward.room_id=v_room and reward.user_id=host_id),
    'Winning account XP must be recorded at fourfold';
  assert (select xp=100 and human_match_multiplier=2 and weekend_multiplier=2
    from public.bf_mini_xp_rewards reward where reward.room_id=v_room and reward.user_id=guest_id),
    'Losing account XP remains positive and receives both multipliers';
  assert (select total_xp=before_host_xp+800 from public.profiles where id=host_id)
    and (select total_xp=before_guest_xp+100 from public.profiles where id=guest_id),
    'Match XP and the separate daily-win bonus must match profile changes exactly once';
  assert (select coins=400 and account_xp=400
      and human_match_multiplier=2 and weekend_multiplier=2
    from public.bf_minigame_daily_first_win_bonus
    where user_id=host_id and game='connect_four' and match_id=v_room),
    'Human Connect Four daily rewards must also stack with Double Weekend';
  select state into settled_state from public.bf_mini_rooms where id=v_room;
  assert (settled_state#>>'{results,0,coins}')::integer=200
    and (settled_state#>>'{results,1,coins}')::integer=20,
    'The final match state must show the credited weekend totals';
  select balance into before_host_balance from public.bf_wallets where user_id=host_id;
  assert not public.bf_mini_commit(v_room,version_value,match_state,host_id,request_id);
  select balance into balance_after from public.bf_wallets where user_id=host_id;
  assert balance_after=before_host_balance,
    'A completed result cannot be credited again on retry';

  -- A human against a bot keeps its former bot-only reward rule, including
  -- the existing weekend multiplier but without a new human-match multiplier.
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  v_room:=public.bf_mini_lobby('create',
    '{"game":"connect_four","capacity":2,"connect_four_difficulty":"normal"}');
  perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',v_room));
  perform public.bf_mini_lobby('fill_bots',jsonb_build_object('room_id',v_room));
  perform public.bf_mini_lobby('start',jsonb_build_object('room_id',v_room));
  select version into version_value from public.bf_mini_rooms where id=v_room;
  select total_xp into before_host_xp from public.profiles where id=host_id;
  assert public.bf_mini_commit(v_room,version_value,
    '{"game":"connect_four","results":[{"seat":0,"outcome":"win"},{"seat":1,"outcome":"loss"}]}');
  assert (select amount=100 and details->>'human_match_multiplier'='1'
      and details->>'weekend_reward_multiplier'='2'
    from public.bf_coin_events
    where user_id=host_id and event_key='mini-result:'||v_room::text),
    'Bot-only positive coins keep only their existing weekend multiplier';
  assert (select xp=200 and human_match_multiplier=1 and weekend_multiplier=2
    from public.bf_mini_xp_rewards reward where reward.room_id=v_room and reward.user_id=host_id),
    'Bot-only XP keeps its original weekend behavior';
  assert (select total_xp=before_host_xp+200 from public.profiles where id=host_id),
    'Bot-only XP is not multiplied by human participation';

  -- Online Chess and Checkers use the same verified human roster. Their
  -- ordinary positive win/loss coin awards double without changing the
  -- pre-existing board-game XP or daily-claim rules.
  perform set_config('bf.test_weekend','false',true);
  foreach game_name in array array['chess','checkers'] loop
    perform set_config('request.jwt.claim.sub',host_id::text,true);
    v_room:=public.bf_mini_lobby('create',
      jsonb_build_object('game',game_name,'capacity',2));
    select code into room_code from public.bf_mini_rooms where id=v_room;
    perform set_config('request.jwt.claim.sub',guest_id::text,true);
    perform public.bf_mini_lobby('join',jsonb_build_object('code',room_code));
    perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',v_room));
    perform set_config('request.jwt.claim.sub',host_id::text,true);
    perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',v_room));
    perform public.bf_mini_lobby('start',jsonb_build_object('room_id',v_room));
    select version into version_value from public.bf_mini_rooms where id=v_room;
    assert public.bf_mini_commit(v_room,version_value,
      jsonb_build_object('game',game_name,'results',jsonb_build_array(
        jsonb_build_object('seat',0,'outcome','win'),
        jsonb_build_object('seat',1,'outcome','loss')
      )));
    assert (select amount=40 and details->>'human_match_multiplier'='2'
      from public.bf_coin_events
      where user_id=host_id and event_key='mini-result:'||v_room::text),
      game_name||' human match win coins must double';
    assert (select amount=10 and details->>'human_match_multiplier'='2'
      from public.bf_coin_events
      where user_id=guest_id and event_key='mini-result:'||v_room::text),
      game_name||' human match loss coins must double without changing the loss outcome';
  end loop;

  -- Blackjack keeps the original wager charge and negative-loss outcome,
  -- doubling only its positive human win credit.
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  v_room:=public.bf_mini_lobby('create','{"game":"blackjack","capacity":2}');
  select code into room_code from public.bf_mini_rooms where id=v_room;
  perform set_config('request.jwt.claim.sub',guest_id::text,true);
  perform public.bf_mini_lobby('join',jsonb_build_object('code',room_code));
  perform public.bf_mini_lobby('ready',
    jsonb_build_object('room_id',v_room,'bet',10));
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  perform public.bf_mini_lobby('ready',
    jsonb_build_object('room_id',v_room,'bet',10));
  select balance into before_guest_balance from public.bf_wallets where user_id=guest_id;
  perform public.bf_mini_lobby('start',jsonb_build_object('room_id',v_room));
  select version into version_value from public.bf_mini_rooms where id=v_room;
  assert public.bf_mini_commit(v_room,version_value,
    '{"game":"blackjack","results":[{"seat":0,"outcome":"win"},{"seat":1,"outcome":"loss"}]}');
  assert (select amount=40 and details->>'human_match_multiplier'='2'
      and coalesce((details->>'weekend_reward_multiplier')::integer,1)=1
    from public.bf_coin_events
    where user_id=host_id and event_key='mini-result:'||v_room::text),
    'Blackjack human wins double after the unchanged bet payout formula';
  assert (select amount=-10 from public.bf_coin_events
    where user_id=guest_id and event_key='mini-bet:'||v_room::text),
    'Human-match rewards must not change Blackjack wager debits';
  assert not exists(select 1 from public.bf_coin_events
    where user_id=guest_id and event_key='mini-result:'||v_room::text),
    'A Blackjack loss must not receive a positive reward bonus';
  assert (select balance=before_guest_balance-10 from public.bf_wallets where user_id=guest_id),
    'The Blackjack wager loss must remain unchanged by human-match rewards';
  assert (select coins=200 and account_xp=200
      and human_match_multiplier=2 and weekend_multiplier=1
    from public.bf_minigame_daily_first_win_bonus
    where user_id=host_id and game='blackjack' and match_id=v_room),
    'Blackjack daily rewards must receive the human multiplier exactly once';

  -- A negative YouKnow score is never multiplied. Its independent positive
  -- card-play coins receive the human and weekend multipliers, including when
  -- the net transaction remains a loss.
  perform set_config('bf.test_weekend','true',true);
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  v_room:=public.bf_mini_lobby('create',
    '{"game":"youknow","capacity":2,"mode":"solo","coin_multiplier":1}');
  select code into room_code from public.bf_mini_rooms where id=v_room;
  perform set_config('request.jwt.claim.sub',guest_id::text,true);
  perform public.bf_mini_lobby('join',
    jsonb_build_object('code',room_code,'coin_multiplier',5));
  perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',v_room));
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',v_room));
  perform public.bf_mini_lobby('start',jsonb_build_object('room_id',v_room));
  select total_xp into before_guest_xp from public.profiles where id=guest_id;
  update public.bf_mini_rooms
  set state=jsonb_build_object(
    'game','youknow',
    'youknow_card_play_events',jsonb_build_array(
      jsonb_build_object('seat',1,'step',1)
    )
  )
  where id=v_room;
  assert (select account_xp=4 and human_match_multiplier=2 and weekend_multiplier=2
    from public.bf_mini_card_play_rewards reward
    where reward.room_id=v_room and reward.seat=1 and reward.step=1),
    'YouKnow card-play XP must stack human and weekend rewards once';

  match_state:=jsonb_build_object(
    'game','youknow',
    'players',jsonb_build_array(
      jsonb_build_object('seat',0,'hand','[]'::jsonb),
      jsonb_build_object('seat',1,'hand',jsonb_build_array(
        jsonb_build_object('value','wild'),
        jsonb_build_object('value','draw4'),
        jsonb_build_object('value','8')
      ))
    ),
    'results',jsonb_build_array(
      jsonb_build_object('seat',0,'outcome','win','coins',999999),
      jsonb_build_object('seat',1,'outcome','loss','coins',999999)
    ),
    'youknow_card_play_events',jsonb_build_array(
      jsonb_build_object('seat',1,'step',1),
      jsonb_build_object('seat',1,'step',2)
    )
  );
  select value into base_result
  from jsonb_array_elements(
    public.bf_youknow_results_v5(match_state,'solo',2)
  )
  where (value->>'seat')::integer=1;
  select value into host_base_result
  from jsonb_array_elements(
    public.bf_youknow_results_v5(match_state,'solo',2)
  )
  where (value->>'seat')::integer=0;
  assert (base_result->>'coins')::integer<0,
    'The YouKnow test fixture must produce a negative scored loss';
  assert (host_base_result->>'coins')::integer>0,
    'The YouKnow test fixture must also produce a positive scored win';
  select version into version_value from public.bf_mini_rooms where id=v_room;
  assert public.bf_mini_commit(v_room,version_value,match_state,host_id,gen_random_uuid());
  assert (select amount=(host_base_result->>'coins')::integer*4
      and details->>'human_match_multiplier'='2'
      and details->>'weekend_reward_multiplier'='2'
    from public.bf_coin_events
    where user_id=host_id and event_key='mini-result:'||v_room::text),
    'Positive YouKnow scores must receive the human and weekend multipliers exactly once';
  assert (select amount=(base_result->>'coins')::integer*5+16
      and (details->>'coin_multiplier')::integer=5
      and (details->>'base_card_play_coins')::integer=4
      and (details->>'card_play_coins')::integer=16
      and details->>'human_match_multiplier'='2'
      and details->>'weekend_reward_multiplier'='2'
    from public.bf_coin_events
    where user_id=guest_id and event_key='mini-result:'||v_room::text),
    'YouKnow must preserve its negative stake-scaled score while multiplying card-play coin rewards';
  assert (select xp=160 and human_match_multiplier=2 and weekend_multiplier=2
    from public.bf_mini_xp_rewards reward where reward.room_id=v_room and reward.user_id=guest_id),
    'YouKnow loss XP must double even though its coin outcome is negative';
  assert (select total_xp=before_guest_xp+168 from public.profiles where id=guest_id),
    'Card-play and match XP must be credited exactly once at the saved multipliers';
  assert (select count(*)=2 and bool_and(account_xp=4)
    from public.bf_mini_card_play_rewards reward
    where reward.room_id=v_room and reward.seat=1),
    'Final unrecorded card plays must receive one separate XP receipt each';

  -- Trophy Wars keeps the departed teammate in the original human roster for
  -- the active player, but the existing forfeiture still denies that leaver.
  perform set_config('bf.test_weekend','false',true);
  trophy_state:=jsonb_build_object(
    'stats',jsonb_build_object('south',jsonb_build_object('knockouts',0,'base_hits',0)),
    'player_stats',jsonb_build_object(
      host_id::text,jsonb_build_object('knockouts',0,'base_hits',0),
      guest_id::text,jsonb_build_object('knockouts',0,'base_hits',0)
    ),
    'pieces','[]'::jsonb
  );
  insert into public.bf_trophy_wars_matches(
    id,user_id,request_id,state,co_op_status,co_op_user_id,co_op_left_user_id
  )
  values(
    trophy_match_id,host_id,gen_random_uuid(),'{}'::jsonb,
    'bot',guest_id,guest_id
  );
  select total_xp into before_host_xp from public.profiles where id=host_id;
  select total_xp into before_guest_xp from public.profiles where id=guest_id;
  payout:=public.bf_trophy_wars_finish_coop(
    trophy_match_id,trophy_state,'south'
  );
  assert (payout#>>array['players',host_id::text,'coins'])::integer=500
      and (payout#>>array['players',host_id::text,'xp'])::integer=300
      and (payout#>>array['players',host_id::text,'human_match_multiplier'])::integer=2,
    'Trophy Wars co-op human payouts must double after the existing formula';
  assert (select amount=500
    from public.bf_coin_events
    where user_id=host_id
      and event_key='trophy-wars-coop:'||trophy_match_id::text||':'||host_id::text),
    'Trophy Wars primary coins must settle through the exactly-once ledger';
  assert (select total_xp=before_host_xp+500 from public.profiles where id=host_id),
    'Trophy Wars co-op plus its daily first-win XP must be credited once';
  assert (select total_xp=before_guest_xp from public.profiles where id=guest_id),
    'A forfeited teammate must retain the existing no-reward rule';
  assert (select amount=20 from public.bf_trophy_wars_gem_events
    where user_id=host_id and event_key='match:'||trophy_match_id::text),
    'The human multiplier must not change Trophy Wars gems';
  select balance into before_host_balance from public.bf_wallets where user_id=host_id;
  assert public.bf_trophy_wars_finish_coop(
    trophy_match_id,trophy_state,'south'
  )=payout;
  assert (select balance=before_host_balance from public.bf_wallets where user_id=host_id),
    'Retrying co-op settlement must not award coins twice';

  raise notice 'PASS: human and bot minigame rewards, Blackjack stakes, YouKnow wins/losses/card-play, board-game coins, Double Weekend, co-op bonuses, forfeits, and exact-once retries.';
end
$test$;
rollback;
