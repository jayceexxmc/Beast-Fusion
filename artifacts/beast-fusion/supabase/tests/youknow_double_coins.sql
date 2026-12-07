begin;

do $test$
declare
  player_ids uuid[]:=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
  multipliers integer[]:=array[2,5,10,1];
  starting_balances bigint[]:=array[2000,500,2000,1000];
  expected_amounts integer[]:=array[438,-876,702,-30];
  expected_base integer[]:=array[216,-176,70,-30];
  expected_card_coins integer[]:=array[6,4,2,0];
  expected_card_xp integer[]:=array[2,2,1,0];
  xp_before integer[]:=array[0,0,0,0];
  wallet_before bigint[]:=array[0,0,0,0];
  v_room_id uuid;
  room_code text;
  room_version integer;
  state_payload jsonb;
  final_payload jsonb;
  settled jsonb;
  request_id uuid:=gen_random_uuid();
  balance_after bigint;
  wallet_event_total bigint;
  wallet_current bigint;
  xp_current integer;
  i integer;
begin
  for i in 1..4 loop
    insert into auth.users(id,email,raw_user_meta_data)
    values(
      player_ids[i],
      'youknow-double-'||i||'-'||left(player_ids[i]::text,8)||'@game.test',
      jsonb_build_object('username','DoubleYouKnow'||i||left(player_ids[i]::text,8))
    );
    insert into public.bf_wallets(user_id,balance)
    values(player_ids[i],starting_balances[i])
    on conflict(user_id) do update set balance=excluded.balance;
  end loop;

  perform set_config('request.jwt.claim.sub',player_ids[1]::text,true);
  v_room_id:=public.bf_mini_lobby('create',jsonb_build_object(
    'game','youknow','capacity',4,'mode','solo','coin_multiplier',multipliers[1]
  ));
  select code into room_code from public.bf_mini_rooms where id=v_room_id;
  assert (select reward_version=5 from public.bf_mini_rooms where id=v_room_id),
    'New YouKnow rooms must use the doubled-coin settlement version';

  for i in 2..4 loop
    perform set_config('request.jwt.claim.sub',player_ids[i]::text,true);
    perform public.bf_mini_lobby('join',jsonb_build_object(
      'code',room_code,'coin_multiplier',multipliers[i]
    ));
  end loop;
  for i in 1..4 loop
    perform set_config('request.jwt.claim.sub',player_ids[i]::text,true);
    perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',v_room_id));
    select total_xp into xp_current from public.profiles where id=player_ids[i];
    xp_before[i]:=xp_current;
  end loop;
  perform set_config('request.jwt.claim.sub',player_ids[1]::text,true);
  perform public.bf_mini_lobby('start',jsonb_build_object('room_id',v_room_id));
  for i in 1..4 loop
    select balance into wallet_current from public.bf_wallets where user_id=player_ids[i];
    wallet_before[i]:=wallet_current;
  end loop;

  state_payload:=jsonb_build_object(
    'game','youknow',
    'youknow_card_play_events',jsonb_build_array(
      jsonb_build_object('seat',0,'step',1),
      jsonb_build_object('seat',0,'step',2),
      jsonb_build_object('seat',1,'step',1),
      jsonb_build_object('seat',1,'step',2),
      jsonb_build_object('seat',2,'step',1)
    )
  );
  update public.bf_mini_rooms set state=state_payload where id=v_room_id;
  assert (select sum(coins)=4 from public.bf_mini_card_play_rewards
    where room_id=v_room_id and seat=0),
    'Each played card in a new room must accrue two fixed coins';
  for i in 1..4 loop
    assert (select total_xp=xp_before[i]+expected_card_xp[i]
      from public.profiles where id=player_ids[i]),
      'Played cards must continue to award exactly one XP each, independent of their coin bonus';
  end loop;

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
  assert public.bf_mini_commit(v_room_id,room_version,final_payload,player_ids[1],request_id);
  assert not public.bf_mini_commit(v_room_id,room_version,final_payload,player_ids[1],request_id),
    'A retry must not settle doubled coins or per-card bonuses twice';
  select state into settled from public.bf_mini_rooms where id=v_room_id;

  for i in 1..4 loop
    assert (
      select amount=expected_amounts[i]
        and (details->>'coin_multiplier')::integer=multipliers[i]
        and (details->>'base_scored_coins')::integer=expected_base[i]
        and (details->>'card_play_coins')::integer=expected_card_coins[i]
      from public.bf_coin_events
      where user_id=player_ids[i] and event_key='mini-result:'||v_room_id
    ),'The settled event must show doubled match coins, stake multiplier, and fixed card coins';
    if expected_amounts[i]>0 then
      assert (
        select won_coins=expected_amounts[i] and wins=1
        from public.bf_youknow_weekly_entries
        where user_id=player_ids[i]
          and week_start=public.bf_ranked_week_start((
            select created_at from public.bf_coin_events
            where user_id=player_ids[i] and event_key='mini-result:'||v_room_id
          ))
      ),'Weekly standings must include the actual doubled winning transaction';
    else
      assert not exists(
        select 1 from public.bf_youknow_weekly_entries where user_id=player_ids[i]
          and week_start=public.bf_ranked_week_start((
            select created_at from public.bf_coin_events
            where user_id=player_ids[i] and event_key='mini-result:'||v_room_id
          ))
      ),'Losing transactions must not increase weekly winning-coin standings';
    end if;
    assert (
      select (result->>'coins')::integer=expected_amounts[i]
        and (result->>'base_scored_coins')::integer=expected_base[i]
        and (result->>'card_play_coins')::integer=expected_card_coins[i]
      from jsonb_array_elements(settled->'results') result
      where (result->>'seat')::integer=i-1
    ),'The result summary must match the actual settled coin amount';
    select balance into balance_after from public.bf_wallets where user_id=player_ids[i];
    select coalesce(sum(amount),0) into wallet_event_total
      from public.bf_coin_events where user_id=player_ids[i];
    assert balance_after=wallet_before[i]+wallet_event_total,
      'Wallet balance at seat '||i::text||' must match the full coin-event ledger delta';
  end loop;

  assert (select count(*)=6 and bool_and(coin_settled)
    from public.bf_mini_card_play_rewards where room_id=v_room_id),
    'All card-play coin receipts, including the final unrecorded event, settle once';
  assert not exists(
    select 1 from public.bf_coin_events
    where kind='minigame' and event_key like 'mini-card-play:'||v_room_id||':%'
  ),'Per-card coins must not also be credited through a separate transaction';
  raise notice 'PASS: YouKnow doubles match wins/losses, adds fixed +2 card coins after stakes, preserves XP, weekly totals, and retry idempotency.';
end
$test$;

rollback;
