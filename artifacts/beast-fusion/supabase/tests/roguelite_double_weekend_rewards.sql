\set ON_ERROR_STOP on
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
  v_xp_before bigint;
  v_xp_after bigint;
  v_coin_amount bigint;
  v_coin_xp bigint;
  v_coin_multiplier integer;
  v_coin_events integer;
  v_coin_events_after_retry integer;
  v_result jsonb;
  v_summary jsonb;
  v_text_summary text;
  v_expected integer;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable database only.';
  end if;

  if public.bf_is_double_reward_weekend('2026-11-27 14:59:00 America/New_York'::timestamptz)
    or not public.bf_is_double_reward_weekend('2026-11-27 15:00:00 America/New_York'::timestamptz)
    or not public.bf_is_double_reward_weekend('2026-11-29 23:59:00 America/New_York'::timestamptz)
    or public.bf_is_double_reward_weekend('2026-11-30 00:00:00 America/New_York'::timestamptz) then
    raise exception 'Rogue Run must use the shared Friday 3 PM to Sunday Eastern bonus window.';
  end if;

  -- The disposable test controls the shared weekend predicate so the full
  -- settlement can be exercised deterministically on both bonus states.
  create or replace function public.bf_is_double_reward_weekend(
    p_at timestamptz default clock_timestamp()
  )
  returns boolean
  language sql
  stable
  security definer
  set search_path=pg_catalog,pg_temp
  as $weekend_override$
    select coalesce(nullif(current_setting('bf.test_double_weekend',true),'')::boolean,false)
  $weekend_override$;

  for scenario in
    select * from (values
      ('weekday ordinary bot win'::text,false,true,0,0,250),
      ('weekend ordinary bot win'::text,false,true,0,0,250),
      ('weekend boss win'::text,true,true,0,0,1500),
      ('weekend bonus-coin bot win'::text,false,true,200,0,450),
      ('weekend RP bot win'::text,false,true,300,10,250),
      ('weekend bot loss'::text,false,false,100,0,0)
    ) as cases(label,is_boss,player_won,bonus_coins,rp_boost,base_coins)
  loop
    v_user:=gen_random_uuid();
    v_deck:=gen_random_uuid();
    v_run:=gen_random_uuid();
    v_match:=gen_random_uuid();
    perform set_config(
      'bf.test_double_weekend',
      case when scenario.label like 'weekend%' then 'true' else 'false' end,
      true
    );

    insert into auth.users(id,email,raw_user_meta_data)
    values(
      v_user,
      'roguelite-weekend-'||v_user::text||'@test.invalid',
      jsonb_build_object('username','RogueWeekend'||left(replace(v_user::text,'-',''),8))
    );
    perform set_config('request.jwt.claim.sub',v_user::text,true);
    perform public.initialize_profile();
    perform set_config('bf.weekend_skip_xp','true',true);
    update public.profiles
    set total_xp=1002450,level=public.level_for_xp(1002450)
    where id=v_user;
    perform set_config('bf.weekend_skip_xp','false',true);

    insert into public.bf_wallets(user_id,balance) values(v_user,1000)
    on conflict(user_id) do update set balance=1000;
    insert into public.bf_complex_decks(id,owner_id,name,card_ids)
    values(v_deck,v_user,'Roguelite weekend reward fixture',
      array(select gen_random_uuid() from generate_series(1,16)));
    insert into public.bf_complex_roguelite_runs(id,user_id,status,level)
    values(v_run,v_user,'active',2);
    insert into public.bf_complex_matches(
      id,room_code,host_user_id,host_deck_id,status,guest_is_bot,state,
      roguelite_run_id,roguelite_opponent_name
    ) values(
      v_match,
      upper(substr(replace(v_match::text,'-',''),1,12)),
      v_user,
      v_deck,
      'complete',
      true,
      jsonb_build_object(
        'winnerUserId',
        case when scenario.player_won then v_user::text else '00000000-0000-4000-8000-000000000001' end,
        'result',jsonb_build_object('laneTotals','{}'::jsonb)
      ),
      v_run,
      scenario.label
    );
    insert into public.bf_complex_roguelite_battles(
      run_id,match_id,level,boss,optional_boss,opponent_name,opponent_deck,status
    ) values(
      v_run,v_match,2,scenario.is_boss,true,scenario.label,
      jsonb_build_object('encounter',jsonb_build_object(
        'bonus_coins',scenario.bonus_coins,
        'rp_boost',scenario.rp_boost
      )),
      'complete'
    ) returning id into v_battle;
    update public.bf_complex_matches set roguelite_battle_id=v_battle where id=v_match;

    select balance into v_wallet_before from public.bf_wallets where user_id=v_user;
    select total_xp into v_xp_before from public.profiles where id=v_user;
    v_result:=public.bf_roguelite_settle_match(v_match);
    v_expected:=scenario.base_coins
      * case when scenario.label like 'weekend%' and scenario.player_won then 2 else 1 end;

    select balance into v_wallet_after from public.bf_wallets where user_id=v_user;
    select total_xp into v_xp_after from public.profiles where id=v_user;
    select last_result->>'summary' into v_text_summary
    from public.bf_complex_roguelite_runs where id=v_run;
    select count(*) into v_coin_events from public.bf_coin_events
    where user_id=v_user and event_key='roguelite-win:'||v_match::text;
    select amount,
      (details->>'account_xp')::bigint,
      (details->>'reward_bonus_multiplier')::integer
    into v_coin_amount,v_coin_xp,v_coin_multiplier
    from public.bf_coin_events
    where user_id=v_user and event_key='roguelite-win:'||v_match::text;
    v_summary:=public.bf_roguelite_battle_rp_summary(v_user,v_match);

    if (scenario.player_won and v_wallet_after-v_wallet_before<v_expected)
      or (not scenario.player_won and v_wallet_after-v_wallet_before<>0)
      or v_coin_amount is distinct from (case when scenario.player_won then v_expected::bigint else null end)
      or v_xp_after-v_xp_before<>v_expected
      or v_coin_events<>(case when scenario.player_won then 1 else 0 end) then
      raise exception '% awarded % wallet coins / % XP, receipt % coins / % XP, % coin receipts; expected %.',
        scenario.label,v_wallet_after-v_wallet_before,v_xp_after-v_xp_before,
        v_coin_amount,v_coin_xp,v_coin_events,v_expected;
    end if;
    if scenario.player_won and (
      v_coin_amount is distinct from v_expected::bigint
      or v_coin_xp is distinct from v_expected::bigint
      or v_coin_multiplier is distinct from (case when scenario.label like 'weekend%' then 2 else 1 end)
      or v_result#>>'{last_result,coins}'<>v_expected::text
      or v_result#>>'{last_result,account_xp}'<>v_expected::text
      or v_result#>>'{last_result,reward_bonus_multiplier}'<>(case
        when scenario.label like 'weekend%' then '2' else '1' end)
      or v_summary->>'coins'<>v_expected::text
      or v_summary->>'account_xp'<>v_expected::text
      or v_summary->>'reward_bonus_multiplier'<>(case
        when scenario.label like 'weekend%' then '2' else '1' end)
      or position('+'||v_expected::text||' coins and +'||v_expected::text||' account XP' in v_text_summary)=0
    ) then
      raise exception '% has a mismatched coin/XP settlement receipt: %, %.',
        scenario.label,v_result#>'{last_result}',v_summary;
    end if;
    if not scenario.player_won and (
      coalesce(v_result#>>'{last_result,coins}','-1')<>'0'
      or coalesce(v_result#>>'{last_result,account_xp}','-1')<>'0'
      or coalesce(v_summary->>'coins','-1')<>'0'
      or coalesce(v_summary->>'account_xp','-1')<>'0'
    ) then
      raise exception 'A bot loss must not grant coins or account XP.';
    end if;
    if scenario.rp_boost>0 and (
      (select count(*) from public.bf_complex_roguelite_rp_events
        where run_id=v_run and event_key='encounter:'||v_match::text)<>1
      or (select amount from public.bf_complex_roguelite_rp_events
        where run_id=v_run and event_key='encounter:'||v_match::text)<>scenario.rp_boost
    ) then
      raise exception 'Weekend rewards changed the RP-only bot bonus.';
    end if;

    v_wallet_before:=v_wallet_after;
    v_xp_before:=v_xp_after;
    perform public.bf_roguelite_settle_match(v_match);
    select balance into v_wallet_after from public.bf_wallets where user_id=v_user;
    select total_xp into v_xp_after from public.profiles where id=v_user;
    select count(*) into v_coin_events_after_retry from public.bf_coin_events
    where user_id=v_user and event_key='roguelite-win:'||v_match::text;
    if v_wallet_after<>v_wallet_before
      or v_xp_after<>v_xp_before
      or v_coin_events_after_retry<>v_coin_events then
      raise exception 'Retrying % settlement duplicated coin or account XP rewards.',scenario.label;
    end if;
  end loop;

  raise notice 'PASS: Rogue Run weekday/weekend coins, equal account XP, summary receipts, and retry idempotency.';
end
$test$;
rollback;
