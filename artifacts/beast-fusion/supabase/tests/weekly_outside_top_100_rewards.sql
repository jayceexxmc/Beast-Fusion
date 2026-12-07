begin;

do $test$
declare
  player uuid:=gen_random_uuid();
  no_pool_player uuid:=gen_random_uuid();
  top_player uuid:=gen_random_uuid();
  v_week_value date;
  v_message_id uuid;
  v_no_pool_message_id uuid;
  v_top_message_id uuid;
  before_coins bigint;
  no_pool_before_coins bigint;
  result jsonb;
  retry_result jsonb;
  helper_retry jsonb;
  stored_card jsonb;
  card_id uuid;
  catalog_id uuid;
  failed boolean:=false;
begin
  perform set_config('bf.golden_roll_suppressed','on',true);

  assert position('final_position>100' in
    pg_get_functiondef('public.bf_minigame_weekly_settle()'::regprocedure))>0,
    'Weekly settlement should create private rewards for ranks beyond 100';
  assert position('minigame-week-beyond100:' in
    pg_get_functiondef('public.bf_minigame_weekly_settle()'::regprocedure))>0,
    'Outside-top-100 Inbox request IDs should be deterministic';
  assert position('unowned_cards' in
    pg_get_functiondef('public.bf_minigame_weekly_state(text,date)'::regprocedure))>0,
    'A player’s own weekly row should report the outside-top-100 card reward';
  assert position('length(btrim(a.name)) between 1 and 40' in
    pg_get_functiondef('public.bf_minigame_weekly_unowned_card_grant(uuid,uuid)'::regprocedure))>0,
    'Random reward candidates should fit the card name limit';
  assert exists(select 1 from pg_constraint
    where conrelid='public.bf_minigame_weekly_prizes'::regclass
      and conname='bf_minigame_weekly_prizes_reward_shape_check'),
    'Weekly prize rows should allow the 101+ reward while protecting existing top-100 amounts';
  assert not has_function_privilege('anon',
    'public.bf_minigame_weekly_unowned_card_grant(uuid,uuid)','EXECUTE')
    and not has_function_privilege('authenticated',
    'public.bf_minigame_weekly_unowned_card_grant(uuid,uuid)','EXECUTE'),
    'The card-grant helper must remain unavailable to direct client calls';

  insert into auth.users(id,email,raw_user_meta_data)
  values
    (player,'weekly-outside-'||player||'@test.invalid',jsonb_build_object('username','WeeklyRewardQA')),
    (no_pool_player,'weekly-empty-'||no_pool_player||'@test.invalid',jsonb_build_object('username','WeeklyEmptyQA')),
    (top_player,'weekly-top-'||top_player||'@test.invalid',jsonb_build_object('username','WeeklyTopQA'));

  perform set_config('request.jwt.claim.sub',player::text,true);
  perform public.initialize_profile();
  perform set_config('request.jwt.claim.sub',no_pool_player::text,true);
  perform public.initialize_profile();
  perform set_config('request.jwt.claim.sub',top_player::text,true);
  perform public.initialize_profile();

  select week_start into v_week_value
  from public.bf_minigame_weeks
  where game='blackjack' and settled_at is null
  order by week_start desc limit 1;
  assert v_week_value is not null,'A current open weekly minigame period is required';
  assert exists(select 1 from public.bf_crate_animal_pool),
    'The eligible random-card pool should not be empty for this fixture';

  insert into public.bf_wallets(user_id,balance)
  values(player,0),(no_pool_player,0)
  on conflict(user_id) do nothing;
  select balance into before_coins from public.bf_wallets where user_id=player;

  insert into public.bf_inbox_messages(sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
  values('Blackjack Weekly',gen_random_uuid(),'player',player,'Blackjack weekly reward',
    'Claim your outside-top-100 weekly reward.',
    jsonb_build_array(
      jsonb_build_object('kind','coins','quantity',5000,'name','Coins'),
      jsonb_build_object('kind','minigame_weekly_unowned_card','key','blackjack','quantity',1,'name','Random unowned card')
    ),
    jsonb_build_object('source','minigame_weekly','game','blackjack','week_start',v_week_value,'position',101,'reward_scope','outside_top_100')
  ) returning id into v_message_id;
  insert into public.bf_inbox_recipients(user_id,message_id) values(player,v_message_id);
  insert into public.bf_minigame_weekly_prizes(game,week_start,user_id,position,coins,mythics,message_id)
  values('blackjack',v_week_value,player,101,5000,0,v_message_id);

  perform set_config('request.jwt.claim.sub',player::text,true);
  result:=public.bf_inbox_claim(v_message_id);
  assert result->'weekly_unowned_card' is not null,
    'Claiming the Inbox message should return the selected card';
  stored_card:=result->'weekly_unowned_card';
  card_id:=(stored_card->>'id')::uuid;
  catalog_id:=(stored_card->>'source_catalog_id')::uuid;
  assert exists(select 1 from public.bf_crate_animal_pool where id=catalog_id),
    'The selected card should come from the active, non-exclusive animal pool';
  assert (select p.unowned_card=stored_card from public.bf_minigame_weekly_prizes p where p.message_id=v_message_id),
    'The selected card should be stored on the weekly prize for retry safety';
  assert (select balance=before_coins+5000 from public.bf_wallets where user_id=player),
    'The 5,000-coin reward should be credited exactly once';
  assert (select count(*)=1 from public.cards where id=card_id and owner_id=player and source_catalog_id=catalog_id and copies=1),
    'The selected unowned animal should be added as one copy';
  helper_retry:=public.bf_minigame_weekly_unowned_card_grant(player,v_message_id);
  assert helper_retry=stored_card,
    'The grant helper should return the saved card on a repeated call';

  retry_result:=public.bf_inbox_claim(v_message_id);
  assert coalesce((retry_result->>'already_applied')::boolean,false),
    'A repeated Inbox claim should use the already-applied path';
  assert (select balance=before_coins+5000 from public.bf_wallets where user_id=player),
    'Retrying the claim must not credit the coins twice';
  assert (select p.unowned_card=stored_card from public.bf_minigame_weekly_prizes p where p.message_id=v_message_id),
    'Retrying must preserve the original random card';

  -- Fill the entire eligible pool for a second player. The card failure must
  -- roll back the earlier coin update and leave the Inbox claim pending.
  insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description,copies)
  select no_pool_player,a.name,a.element,a.power,'Animal',a.rarity,a.id,a.species,a.art_seed,
    'Rollback-only weekly reward test fixture.',1
  from public.bf_crate_animal_pool a
  where length(btrim(a.name)) between 1 and 40
  on conflict(owner_id,source_catalog_id,is_golden,is_monochrome)
    where source_catalog_id is not null
    do update set copies=1;

  select balance into no_pool_before_coins from public.bf_wallets where user_id=no_pool_player;
  insert into public.bf_inbox_messages(sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
  values('Blackjack Weekly',gen_random_uuid(),'player',no_pool_player,'Blackjack weekly reward',
    'Claim your outside-top-100 weekly reward.',
    jsonb_build_array(
      jsonb_build_object('kind','coins','quantity',5000,'name','Coins'),
      jsonb_build_object('kind','minigame_weekly_unowned_card','key','blackjack','quantity',1,'name','Random unowned card')
    ),
    jsonb_build_object('source','minigame_weekly','game','blackjack','week_start',v_week_value,'position',102,'reward_scope','outside_top_100')
  ) returning id into v_no_pool_message_id;
  insert into public.bf_inbox_recipients(user_id,message_id) values(no_pool_player,v_no_pool_message_id);
  insert into public.bf_minigame_weekly_prizes(game,week_start,user_id,position,coins,mythics,message_id)
  values('blackjack',v_week_value,no_pool_player,102,5000,0,v_no_pool_message_id);

  perform set_config('request.jwt.claim.sub',no_pool_player::text,true);
  begin
    perform public.bf_inbox_claim(v_no_pool_message_id);
  exception when others then
    failed:=true;
    assert sqlerrm like '%No eligible unowned card%',
      'An empty card pool should produce a clear retryable error';
  end;
  assert failed,'The claim should stay pending when no unowned card is available';
  assert (select balance=no_pool_before_coins from public.bf_wallets where user_id=no_pool_player),
    'The empty-pool failure must not partially credit the 5,000 coins';
  assert (select claimed_at is null from public.bf_inbox_recipients where user_id=no_pool_player and message_id=v_no_pool_message_id),
    'The empty-pool failure must leave the Inbox reward unclaimed';
  assert (select p.unowned_card is null from public.bf_minigame_weekly_prizes p where p.message_id=v_no_pool_message_id),
    'The empty-pool failure must not save a partial card result';

  -- The existing top-100 amount remains valid and unchanged.
  insert into public.bf_inbox_messages(sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
  values('Blackjack Weekly',gen_random_uuid(),'player',top_player,'Blackjack weekly reward',
    'Existing top-100 payout fixture.','[]'::jsonb,
    jsonb_build_object('source','minigame_weekly','game','blackjack','week_start',v_week_value,'position',100)
  ) returning id into v_top_message_id;
  insert into public.bf_minigame_weekly_prizes(game,week_start,user_id,position,coins,mythics,message_id)
  values('blackjack',v_week_value,top_player,100,10000,1,v_top_message_id);
  assert exists(select 1 from public.bf_minigame_weekly_prizes
    where game='blackjack' and week_start=v_week_value and user_id=top_player and position=100 and coins=10000 and mythics=1),
    'The established rank-100 payout should remain valid';

  raise notice 'PASS: outside-top-100 settlement contract, single-claim card + coins, pending empty-pool behavior, and unchanged top-100 reward.';
end
$test$;

rollback;
