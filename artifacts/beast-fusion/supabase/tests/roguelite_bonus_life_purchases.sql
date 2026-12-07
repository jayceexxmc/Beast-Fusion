\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_bot constant uuid:='00000000-0000-4000-8000-000000000001';
  v_start jsonb;
  v_prepared jsonb;
  v_result jsonb;
  v_replay jsonb;
  v_run uuid;
  v_match uuid;
  v_shop_request uuid:=gen_random_uuid();
  v_rp_request uuid:=gen_random_uuid();
  v_coin_request uuid:=gen_random_uuid();
  v_balance_before integer;
  v_rp_before integer;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'roguelite-bonus-life-'||v_user||'@test.invalid','{"username":"RogueBonusLifeQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,30000)
    on conflict(user_id) do update set balance=30000;

  v_start:=public.bf_roguelite_start(gen_random_uuid());
  v_run:=(v_start->'run'->>'id')::uuid;
  if v_run is null then raise exception 'The Rogue Run test did not start.'; end if;
  update public.bf_complex_roguelite_runs
    set bonus_lives=0,rogue_points=250 where id=v_run;

  v_prepared:=public.bf_roguelite_prepare_battle(gen_random_uuid());
  v_match:=(v_prepared->'battle'->>'match_id')::uuid;
  if v_match is null then raise exception 'The first Rogue Run battle was not prepared.'; end if;
  update public.bf_complex_matches
    set status='complete',
      state=jsonb_set(coalesce(state,'{}'::jsonb),'{winnerUserId}',to_jsonb(v_bot::text),true)
    where id=v_match;

  v_result:=public.bf_roguelite_settle_match(v_match);
  if v_result->'run'->>'status'<>'awaiting_life'
    or (v_result->'run'->>'bonus_lives')::integer<>0
    or v_result->'run'->'last_result'->>'outcome'<>'loss' then
    raise exception 'A defeat without lives should wait for a purchase or forfeit: %',v_result->'run';
  end if;

  select balance into v_balance_before from public.bf_wallets where user_id=v_user;
  select rogue_points into v_rp_before from public.bf_complex_roguelite_runs where id=v_run;
  v_result:=public.bf_roguelite_action(
    v_shop_request,'buy_bonus_life','{"source":"shop","currency":"coins"}'::jsonb
  );
  if (v_result->'run'->>'bonus_lives')::integer<>1
    or (v_result->'run'->>'wallet_coins')::integer<>v_balance_before-10000
    or not exists(
      select 1 from jsonb_array_elements(v_result->'run'->'shop') offer
      where offer->>'id'='bonus_life' and coalesce((offer->>'purchased')::boolean,false)
    ) then
    raise exception 'Shop Bonus Life mismatch: lives %, coins % (expected %), shop marked purchased %',
      v_result->'run'->>'bonus_lives',v_result->'run'->>'wallet_coins',v_balance_before-10000,
      exists(select 1 from jsonb_array_elements(v_result->'run'->'shop') offer
        where offer->>'id'='bonus_life' and coalesce((offer->>'purchased')::boolean,false));
  end if;
  v_replay:=public.bf_roguelite_action(
    v_shop_request,'buy_bonus_life','{"source":"shop","currency":"coins"}'::jsonb
  );
  if (v_replay->'run'->>'bonus_lives')::integer<>1
    or (v_replay->'run'->>'wallet_coins')::integer<>v_balance_before-10000 then
    raise exception 'Replaying a shop purchase charged or granted the Bonus Life twice.';
  end if;

  v_result:=public.bf_roguelite_action(
    v_rp_request,'buy_bonus_life','{"source":"defeat","currency":"RP"}'::jsonb
  );
  if (v_result->'run'->>'bonus_lives')::integer<>2
    or (v_result->'run'->>'rogue_points')::integer<>v_rp_before-100
    or v_result->'run'->>'status'<>'awaiting_life' then
    raise exception 'Defeat RP purchase mismatch: lives %, RP % (expected %), status %',
      v_result->'run'->>'bonus_lives',v_result->'run'->>'rogue_points',v_rp_before-100,
      v_result->'run'->>'status';
  end if;

  v_result:=public.bf_roguelite_action(
    v_coin_request,'buy_bonus_life','{"source":"defeat","currency":"coins"}'::jsonb
  );
  if (v_result->'run'->>'bonus_lives')::integer<>3
    or (v_result->'run'->>'wallet_coins')::integer<>v_balance_before-20000 then
    raise exception 'Defeat coin purchase mismatch: lives %, coins % (expected %)',
      v_result->'run'->>'bonus_lives',v_result->'run'->>'wallet_coins',v_balance_before-20000;
  end if;

  begin
    perform public.bf_roguelite_action(
      gen_random_uuid(),'buy_bonus_life','{"source":"defeat","currency":"RP"}'::jsonb
    );
    raise exception 'The action accepted more than three Bonus Lives.';
  exception when others then
    if sqlerrm not like '%maximum of 3 Bonus Lives%' then raise; end if;
  end;
end
$test$;
rollback;
