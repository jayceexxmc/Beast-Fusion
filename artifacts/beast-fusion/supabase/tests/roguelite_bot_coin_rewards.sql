begin;
do $test$
declare
  scenario record;
  v_user uuid;
  v_deck uuid;
  v_run uuid;
  v_match uuid;
  v_battle uuid;
  v_wallet_before bigint;
  v_wallet_after bigint;
  v_summary text;
  v_coin_event_amount bigint;
  v_receipt_bonus_coins integer;
  v_coin_events integer;
  v_coin_events_after_retry integer;
  v_result jsonb;
  v_definition text;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable database only.';
  end if;

  if public.bf_roguelite_bonus_coin_amount(0)<>100
    or public.bf_roguelite_bonus_coin_amount(0.049999)<>100
    or public.bf_roguelite_bonus_coin_amount(0.05)<>200
    or public.bf_roguelite_bonus_coin_amount(0.099999)<>200
    or public.bf_roguelite_bonus_coin_amount(0.10)<>300
    or public.bf_roguelite_bonus_coin_amount(0.149999)<>300
    or public.bf_roguelite_bonus_coin_amount(0.15)<>0
    or public.bf_roguelite_bonus_coin_amount(1)<>0
    or public.bf_roguelite_bonus_coin_amount(-0.01)<>0
    or public.bf_roguelite_bonus_coin_amount(null)<>0
    or has_function_privilege('authenticated','public.bf_roguelite_bonus_coin_amount(double precision)','execute') then
    raise exception 'Coin offers must have three disjoint 5-percent buckets and a private helper.';
  end if;
  select pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure)
    into v_definition;
  if strpos(v_definition,'bf_roguelite_bonus_coin_amount(random())')=0
    or strpos(v_definition,'not v_is_boss and coalesce(v_boost,0)=0')=0
    or strpos(v_definition,'''bonus_coins'',v_bonus_coins')=0 then
    raise exception 'Only non-Boss encounters without an RP bonus may roll coin offers.';
  end if;

  for scenario in
    select * from (values
      ('ordinary bot win'::text, false, true, 0, 0, 250),
      ('Boss bot ignores a coin offer'::text, true, true, 300, 0, 1500),
      ('ordinary bot loss'::text, false, false, 100, 0, 0),
      ('ordinary bot with 100 bonus coins'::text, false, true, 100, 0, 350),
      ('ordinary bot with 200 bonus coins'::text, false, true, 200, 0, 450),
      ('ordinary bot with 300 bonus coins'::text, false, true, 300, 0, 550),
      ('RP-eligible bot ignores a coin offer'::text, false, true, 300, 10, 250)
    ) as cases(label, is_boss, player_won, bonus_coins, rp_boost, expected_coins)
  loop
    v_user := gen_random_uuid();
    v_deck := gen_random_uuid();
    v_run := gen_random_uuid();
    v_match := gen_random_uuid();

    insert into auth.users(id, email, raw_user_meta_data)
    values (
      v_user,
      'roguelite-coins-' || v_user::text || '@test.invalid',
      jsonb_build_object('username', 'RogueCoin' || left(replace(v_user::text, '-', ''), 8))
    );
    perform set_config('request.jwt.claim.sub', v_user::text, true);
    perform public.initialize_profile();

    insert into public.bf_wallets(user_id, balance)
    values (v_user, 1000)
    on conflict (user_id) do update set balance = 1000;

    insert into public.bf_complex_decks(id, owner_id, name, card_ids)
    values (
      v_deck,
      v_user,
      'Roguelite coin reward fixture',
      array(select gen_random_uuid() from generate_series(1, 16))
    );
    insert into public.bf_complex_roguelite_runs(id, user_id, status, level)
    values (v_run, v_user, 'active', 2);
    insert into public.bf_complex_matches(
      id, room_code, host_user_id, host_deck_id, status, guest_is_bot, state, roguelite_run_id,
      roguelite_opponent_name
    ) values (
      v_match,
      upper(substr(replace(v_match::text, '-', ''), 1, 12)),
      v_user,
      v_deck,
      'complete',
      true,
      jsonb_build_object(
        'winnerUserId',
        case when scenario.player_won then v_user::text else '00000000-0000-4000-8000-000000000001' end,
        'result',
        jsonb_build_object('laneTotals', '{}'::jsonb)
      ),
      v_run,
      scenario.label
    );
    insert into public.bf_complex_roguelite_battles(
      run_id, match_id, level, boss, optional_boss, opponent_name, opponent_deck, status
    ) values (
      v_run,
      v_match,
      2,
      scenario.is_boss,
      true,
      scenario.label,
      jsonb_build_object('encounter',jsonb_build_object(
        'bonus_coins',scenario.bonus_coins,
        'rp_boost',scenario.rp_boost
      )),
      'complete'
    ) returning id into v_battle;
    update public.bf_complex_matches
    set roguelite_battle_id = v_battle
    where id = v_match;

    select balance into v_wallet_before
    from public.bf_wallets where user_id = v_user;
    v_result := public.bf_roguelite_settle_match(v_match);

    select balance into v_wallet_after
    from public.bf_wallets where user_id = v_user;
    select last_result->>'summary' into v_summary
    from public.bf_complex_roguelite_runs where id = v_run;
    select count(*) into v_coin_events
    from public.bf_coin_events
    where user_id = v_user and event_key = 'roguelite-win:' || v_match::text;
    select amount, (details->>'bonus_coins')::integer
      into v_coin_event_amount,v_receipt_bonus_coins
    from public.bf_coin_events
    where user_id=v_user and event_key='roguelite-win:'||v_match::text;

    if v_wallet_after - v_wallet_before <> scenario.expected_coins then
      raise exception '% credited % coins; expected %.',
        scenario.label, v_wallet_after - v_wallet_before, scenario.expected_coins;
    end if;
    if scenario.player_won and position('+' || scenario.expected_coins::text || ' coins' in v_summary) = 0 then
      raise exception '% summary does not show the credited coin amount: %', scenario.label, v_summary;
    end if;
    if v_result#>>'{last_result,bonus_coins}'<>(case
        when scenario.player_won and not scenario.is_boss and scenario.rp_boost=0
          then scenario.bonus_coins::text
        else '0'
      end)
      or v_coin_event_amount is distinct from (case when scenario.player_won
        then scenario.expected_coins::bigint else null end)
      or coalesce(v_receipt_bonus_coins,0)<>(case
        when scenario.player_won and not scenario.is_boss and scenario.rp_boost=0
          then scenario.bonus_coins
        else 0
      end) then
      raise exception '% has an inconsistent bonus coin receipt.', scenario.label;
    end if;
    if scenario.player_won and scenario.bonus_coins>0
      and not scenario.is_boss and scenario.rp_boost=0
      and position('Includes +'||scenario.bonus_coins::text||' bonus coins' in v_summary)=0 then
      raise exception '% does not explain its bonus coins in the win summary: %', scenario.label, v_summary;
    end if;
    if not scenario.player_won and (
      v_coin_events<>0
      or position('bonus coins' in lower(v_summary))>0
      or v_result#>>'{last_result,bonus_coins}'<>'0'
    ) then
      raise exception 'A loss must not grant coins or report a coin payout: %', v_summary;
    end if;
    if v_coin_events <> (case when scenario.player_won then 1 else 0 end) then
      raise exception '% created an unexpected number of coin events: %', scenario.label, v_coin_events;
    end if;
    if scenario.rp_boost>0 and (
      (select count(*) from public.bf_complex_roguelite_rp_events
        where run_id=v_run and event_key='encounter:'||v_match::text)<>1
      or (select amount from public.bf_complex_roguelite_rp_events
        where run_id=v_run and event_key='encounter:'||v_match::text)<>scenario.rp_boost
    ) then
      raise exception 'The RP-eligible opponent reward changed while coin bonuses were added.';
    end if;

    perform public.bf_roguelite_settle_match(v_match);
    select balance into v_wallet_after from public.bf_wallets where user_id = v_user;
    select count(*) into v_coin_events_after_retry
    from public.bf_coin_events
    where user_id = v_user and event_key = 'roguelite-win:' || v_match::text;
    if v_wallet_after - v_wallet_before <> scenario.expected_coins
      or v_coin_events_after_retry <> v_coin_events then
      raise exception 'Retrying % settlement credited coins more than once.', scenario.label;
    end if;
  end loop;

  raise notice 'PASS: 5-percent bonus coin buckets, eligibility, previews, settlement receipts, and retry idempotency.';
end
$test$;
rollback;
