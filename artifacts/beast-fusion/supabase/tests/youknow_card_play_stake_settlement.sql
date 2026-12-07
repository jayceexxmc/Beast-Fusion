\set ON_ERROR_STOP on
begin;

do $test$
declare
  player_ids uuid[]:=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
  multipliers integer[]:=array[5,10,1,1];
  coin_before bigint[]:=array[0,0,0,0];
  xp_before integer[]:=array[0,0,0,0];
  v_coin_balance bigint;
  v_total_xp integer;
  i integer;
  v_room_id uuid;
  room_code text;
  room_version integer;
  state_payload jsonb;
  final_payload jsonb;
  settled jsonb;
  expected_amounts integer[]:=array[730,-850,143,-14];
  expected_base integer[]:=array[146,-85,143,-14];
  expected_card_coins integer[]:=array[3,3,0,1];
begin
  for i in 1..4 loop
    insert into auth.users(id,email,raw_user_meta_data)
    values(
      player_ids[i],
      'youknow-card-stakes-'||i||'-'||left(player_ids[i]::text,8)||'@game.test',
      jsonb_build_object('username','CardStake'||i||left(player_ids[i]::text,8))
    );
    insert into public.bf_wallets(user_id,balance)
    values(player_ids[i],2000)
    on conflict(user_id) do update set balance=excluded.balance;
  end loop;

  perform set_config('request.jwt.claim.sub',player_ids[1]::text,true);
  v_room_id:=public.bf_mini_lobby('create',jsonb_build_object(
    'game','youknow','capacity',4,'mode','teams','coin_multiplier',multipliers[1]
  ));
  select code into room_code from public.bf_mini_rooms where id=v_room_id;
  for i in 2..4 loop
    perform set_config('request.jwt.claim.sub',player_ids[i]::text,true);
    perform public.bf_mini_lobby('join',jsonb_build_object(
      'code',room_code,'coin_multiplier',multipliers[i]
    ));
  end loop;
  for i in 1..4 loop
    perform set_config('request.jwt.claim.sub',player_ids[i]::text,true);
    perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',v_room_id));
  end loop;
  perform set_config('request.jwt.claim.sub',player_ids[1]::text,true);
  perform public.bf_mini_lobby('start',jsonb_build_object('room_id',v_room_id));

  for i in 1..4 loop
    select balance into v_coin_balance from public.bf_wallets where user_id=player_ids[i];
    coin_before[i]:=v_coin_balance;
    select total_xp into v_total_xp from public.profiles where id=player_ids[i];
    xp_before[i]:=v_total_xp;
  end loop;

  state_payload:=jsonb_build_object(
    'game','youknow',
    'youknow_card_play_events',jsonb_build_array(
      jsonb_build_object('seat',0,'step',1),
      jsonb_build_object('seat',0,'step',2),
      jsonb_build_object('seat',1,'step',1),
      jsonb_build_object('seat',1,'step',2),
      jsonb_build_object('seat',1,'step',3),
      jsonb_build_object('seat',3,'step',1)
    )
  );
  update public.bf_mini_rooms set state=state_payload where id=v_room_id;

  assert (select balance=coin_before[1] from public.bf_wallets where user_id=player_ids[1]),
    'Card-play coins must remain pending until match settlement';
  assert (select total_xp=xp_before[1]+2 from public.profiles where id=player_ids[1]),
    'Each card must still award one account XP immediately';
  assert (select total_xp=xp_before[2]+3 from public.profiles where id=player_ids[2]),
    'The card-play XP reward must not use the coin stake multiplier';
  assert (select total_xp=xp_before[3] from public.profiles where id=player_ids[3]),
    'A player with no card plays must receive no card-play XP';
  assert (select total_xp=xp_before[4]+1 from public.profiles where id=player_ids[4]),
    'Each card must still award one account XP regardless of stake';
  assert (select count(*)=6 and bool_and(not coin_settled)
    from public.bf_mini_card_play_rewards reward where reward.room_id=v_room_id),
    'Played cards must be recorded as pending match-settlement coins';

  final_payload:=jsonb_build_object(
    'game','youknow',
    'players',jsonb_build_array(
      jsonb_build_object('seat',0,'hand',jsonb_build_array()),
      jsonb_build_object('seat',1,'hand',jsonb_build_array(
        jsonb_build_object('value','wild'),
        jsonb_build_object('value','draw4'),
        jsonb_build_object('value','8')
      )),
      jsonb_build_object('seat',2,'hand',jsonb_build_array(jsonb_build_object('value','7'))),
      jsonb_build_object('seat',3,'hand',jsonb_build_array(
        jsonb_build_object('value','reverse'),
        jsonb_build_object('value','5')
      ))
    ),
    'results',jsonb_build_array(
      jsonb_build_object('seat',0,'outcome','win','coins',999999),
      jsonb_build_object('seat',1,'outcome','loss','coins',999999),
      jsonb_build_object('seat',2,'outcome','win','coins',999999),
      jsonb_build_object('seat',3,'outcome','loss','coins',999999)
    ),
    'youknow_card_play_events',state_payload->'youknow_card_play_events'
      ||jsonb_build_array(jsonb_build_object('seat',0,'step',3))
  );

  select version into room_version from public.bf_mini_rooms where id=v_room_id;
  assert public.bf_mini_commit(v_room_id,room_version,final_payload);
  assert not public.bf_mini_commit(v_room_id,room_version,final_payload),
    'Retrying a settled room version must not pay twice';

  select state into settled from public.bf_mini_rooms where id=v_room_id;
  for i in 1..4 loop
    assert (
      select amount=expected_amounts[i]
        and (details->>'coin_multiplier')::integer=multipliers[i]
        and (details->>'card_play_coins')::integer=expected_card_coins[i]
      from public.bf_coin_events
      where user_id=player_ids[i] and event_key='mini-result:'||v_room_id
    ),'The card-play contribution must be included before positive or negative stake scaling';
    assert (
      select (result->>'coins')::integer=expected_amounts[i]
        and (result->>'base_scored_coins')::integer=expected_base[i]
        and (result->>'card_play_coins')::integer=expected_card_coins[i]
      from jsonb_array_elements(settled->'results') result
      where (result->>'seat')::integer=i-1
    ),'The settled result should expose the base card-play contribution';
  end loop;

  assert (select count(*)=7 and bool_and(coin_settled)
    from public.bf_mini_card_play_rewards reward where reward.room_id=v_room_id),
    'All card coins must be marked settled exactly once';
  assert not exists(
    select 1 from public.bf_coin_events
    where kind='minigame' and event_key like 'mini-card-play:'||v_room_id||':%'
  ),'Signed-stakes rooms must not receive a second standalone per-card coin credit';
  raise notice 'PASS: YouKnow card coins join signed win/loss settlement, scale by each stake, and XP stays fixed at one per play.';
end
$test$;

rollback;
