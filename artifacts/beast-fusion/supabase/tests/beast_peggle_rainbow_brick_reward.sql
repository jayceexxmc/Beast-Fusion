\set ON_ERROR_STOP on
begin;

do $test$
declare
  player_id uuid:=gen_random_uuid();
  run_id uuid:=gen_random_uuid();
  level_id uuid;
  first_response jsonb;
  retry_response jsonb;
  reward jsonb;
  wallet_before bigint;
  wallet_after bigint;
  hit jsonb:=jsonb_build_object(
    'cleared_peg_ids',jsonb_build_array(1),
    'path',jsonb_build_array(
      jsonb_build_object('x',500,'y',112),
      jsonb_build_object('x',500,'y',300),
      jsonb_build_object('x',500,'y',1455)
    ),
    'paths',jsonb_build_array(jsonb_build_array(
      jsonb_build_object('x',500,'y',112),
      jsonb_build_object('x',500,'y',300),
      jsonb_build_object('x',500,'y',1455)
    )),
    'hits',jsonb_build_array(jsonb_build_object(
      'peg_id',1,'kind','rainbow','x',500,'y',300,'points',10,
      'path_index',0,'path_distance',188
    )),
    'score_delta',10,
    'balls_remaining',9,
    'orange_remaining',12,
    'status','active',
    'preview_ready',false,
    'bucket_phase',0,
    'bucket_caught',false,
    'extra_ball_awarded',false,
    'card_hit',false,
    'saved_by_powerup',false,
    'powerup_used',null,
    'powerup_charges',0,
    'powerup_skip_shots',0,
    'powerup_choice_pending',false,
    'savior_saves_remaining',0
  );
begin
  assert public.bf_peggle_rainbow_reward_kind(0,false,false)='coins',
    'Coins must remain available when no other reward is eligible';
  assert public.bf_peggle_rainbow_reward_kind(9999,true,false)='card',
    'Eligible animal cards must participate in the reward pool';
  assert public.bf_peggle_rainbow_reward_kind(9999,false,true)='cosmetic',
    'Eligible cosmetics must participate in the reward pool';

  insert into auth.users(id,email,raw_user_meta_data)
  values(player_id,player_id::text||'@peggle-rainbow.test','{"username":"PeggleRainbowQA"}');
  perform set_config('request.jwt.claim.sub',player_id::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance)
  values(player_id,0) on conflict(user_id) do nothing;
  select balance into wallet_before from public.bf_wallets where user_id=player_id;

  insert into public.bf_peggle_runs(id,user_id,status,current_streak,run_score,level_number)
  values(run_id,player_id,'active',0,0,1);
  insert into public.bf_peggle_levels(
    run_id,user_id,request_id,level_number,seed,score,balls_remaining,
    orange_remaining,orange_total,status,started_at
  ) values(
    run_id,player_id,'rainbow-test-start',1,'connected-bricks-v3:rainbow-test',
    0,10,12,12,'active',clock_timestamp()
  ) returning id into level_id;

  first_response:=public.bf_peggle_apply_shot(
    player_id,level_id,'rainbow-test-shot',1,0,hit
  );
  reward:=first_response->'shot'->'rainbow_reward';
  assert reward is not null and reward->>'kind' in ('card','cosmetic','coins'),
    'Breaking a rainbow peg must deliver one eligible reward';
  assert (select rainbow_reward=reward from public.bf_peggle_levels where id=level_id),
    'The delivered reward must be stored on the level for recovery';
  assert (public.bf_peggle_state(player_id)->'level'->'rainbow_reward')=reward,
    'A refreshed level state must include the saved reward';

  retry_response:=public.bf_peggle_apply_shot(
    player_id,level_id,'rainbow-test-shot',1,0,hit
  );
  assert retry_response=first_response,
    'Retrying the same shot request must return the original reward receipt';
  assert (select count(*) from public.bf_cosmetic_items
    where user_id=player_id and source_peggle=level_id)
    =case when reward->>'kind'='cosmetic' then 1 else 0 end,
    'A cosmetic reward must be recorded exactly once and other rewards must not create one';
  assert (select count(*) from public.bf_coin_events
    where user_id=player_id and event_key='beast-peggle-rainbow:'||level_id::text)
    =case when reward->>'kind'='coins' then 1 else 0 end,
    'Coin rewards must be credited exactly once';
  if reward->>'kind'='coins' then
    select balance into wallet_after from public.bf_wallets where user_id=player_id;
    assert wallet_after=wallet_before+1000,
      'The coin fallback must award exactly 1,000 coins';
  elsif reward->>'kind'='card' then
    assert exists(
      select 1 from public.cards
      where owner_id=player_id and source_catalog_id=(reward->'card'->>'card_id')::uuid
    ),'A card reward must grant the exact card shown in the receipt';
  elsif reward->>'kind'='cosmetic' then
    assert exists(
      select 1 from public.bf_cosmetic_items
      where user_id=player_id and source_peggle=level_id
        and key=reward->'cosmetic'->>'key'
        and kind=reward->'cosmetic'->>'kind'
    ),'A cosmetic reward must grant the exact item shown in the receipt';
  end if;

  raise notice 'PASS: rainbow brick rewards are eligible, saved to level state, and exactly once on retry.';
end
$test$;

rollback;
