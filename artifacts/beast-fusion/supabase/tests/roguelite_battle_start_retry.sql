\set ON_ERROR_STOP on
begin;
\if :{?expect_rp_summary}
select set_config('beast.test_roguelite_rp_summary', :'expect_rp_summary', true);
\endif
do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_start jsonb;
  v_first jsonb;
  v_retry jsonb;
  v_setup jsonb;
  v_appearances jsonb;
  v_bot_card_ids uuid[];
  v_run uuid;
  v_match uuid;
  v_battle uuid;
  v_ability text;
  v_card uuid;
  v_art_path text;
  v_source_id uuid;
  v_rp_summary jsonb;
  v_settlement jsonb;
  v_second_match uuid;
  v_second_battle uuid;
  v_card_roll integer;
  v_card_reward jsonb;
  v_run_cards_after integer;
  v_run_card_ids uuid[];
  v_points_earned integer;
  v_summary_total integer;
  i integer;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'roguelite-battle-retry-'||v_user||'@test.invalid','{"username":"RogueBattleRetryQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,3000)
    on conflict(user_id) do update set balance=3000;

  select id into v_ability from public.bf_complex_ability_catalog
    where not fakimal_only and deck_limit is null
    order by id limit 1;
  if v_ability is null then
    raise exception 'Complex Mode ability fixtures are missing';
  end if;
  insert into public.bf_shared_defaults(identity,retired,exclusive)
    select 'animal:'||a.id::text,true,false from public.bf_animal_catalog a
    on conflict(identity) do update set retired=true,exclusive=false;
  for i in 1..32 loop
    insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed,complex_ability_id)
      values('Roguelite battle retry art fixture '||i||' '||left(gen_random_uuid()::text,8),
        'Air',3+((i-1)%8),(array['common','uncommon','rare','epic','legendary'])[((i-1)%5)+1],
        'test animal',632000+i,v_ability)
      returning id into v_card;
    v_art_path:='test/roguelite-battle-retry-'||v_card::text||'.webp';
    insert into public.bf_shared_defaults(identity,image_path,retired,exclusive)
      values('animal:'||v_card::text,v_art_path,false,false)
      on conflict(identity) do update set image_path=excluded.image_path,retired=false,exclusive=false;
    insert into storage.objects(id,bucket_id,name,metadata,owner_id)
      values(gen_random_uuid(),'catalog-art',v_art_path,'{}'::jsonb,null);
  end loop;
  for v_source_id in
    select id from public.bf_active_animal_catalog
    where name like 'Roguelite battle retry art fixture %'
    order by id limit 16
  loop
    perform public.bf_roguelite_grant_card(v_user,v_source_id);
  end loop;

  v_start:=public.bf_roguelite_start(gen_random_uuid());
  v_run:=(v_start->'run'->>'id')::uuid;
  v_first:=public.bf_roguelite_prepare_battle(gen_random_uuid());
  v_match:=(v_first->'battle'->>'match_id')::uuid;
  v_battle:=(v_first->'battle'->>'id')::uuid;
  if v_run is null or v_match is null or v_battle is null then
    raise exception 'The first Roguelite battle was not prepared.';
  end if;

  -- A launch request can fail after preparation commits. A new button attempt
  -- must resume that match instead of rejecting the run as already in progress.
  v_retry:=public.bf_roguelite_prepare_battle(gen_random_uuid());
  if (v_retry->'battle'->>'match_id')::uuid is distinct from v_match
    or (v_retry->'battle'->>'id')::uuid is distinct from v_battle then
    raise exception 'Retry prepared a different Roguelite battle.';
  end if;
  if (select count(*) from public.bf_complex_matches where roguelite_run_id=v_run)<>1
    or (select count(*) from public.bf_complex_roguelite_battles where run_id=v_run)<>1
    or (select count(*) from public.bf_complex_decks where owner_id=v_user and name='Roguelite Floor 1')<>1 then
    raise exception 'Retry created duplicate matches, battles, or run decks.';
  end if;

  v_setup:=public.bf_roguelite_battle_setup(v_user,v_match);
  select array_agg((card->>'cardId')::uuid order by card->>'cardId')
    into v_bot_card_ids
    from jsonb_array_elements(v_setup->'opponent_deck') card;
  update public.bf_complex_matches set state=jsonb_build_object(
    'players',jsonb_build_array(jsonb_build_object(
      'userId','00000000-0000-4000-8000-000000000001',
      'deck',(select jsonb_agg(jsonb_build_object('cardId',card_id::text))
        from unnest(v_bot_card_ids) card_id)
    ))
  ) where id=v_match;
  v_appearances:=public.bf_complex_match_visible_appearances(v_user,v_match,v_bot_card_ids);
  if cardinality(v_bot_card_ids)<>16 or jsonb_array_length(v_appearances)<>16
    or exists(select 1 from jsonb_array_elements(v_appearances) appearance
      where appearance->>'art_path' not like 'shared:%') then
    raise exception 'Roguelite bot cards did not resolve their published animal artwork.';
  end if;

  if current_setting('beast.test_roguelite_rp_summary',true)='on' then
    update public.bf_complex_matches set status='complete' where id=v_match;
    update public.bf_complex_roguelite_battles
      set status='complete',settled_at=clock_timestamp() where id=v_battle;
    insert into public.bf_complex_roguelite_turn_rewards(match_id,run_id,turn,cards_played,lanes_won)
      values(v_match,v_run,1,3,2);
    insert into public.bf_complex_roguelite_rp_events(run_id,event_key,amount,reason) values
      (v_run,'turn:'||v_match::text||':1',6,'turn reward with one Lane Investor bonus'),
      (v_run,'margin:'||v_match::text,2,'match margin'),
      (v_run,'relic-win:'||v_match::text,5,'victory relic'),
      (v_run,'event:'||v_battle::text,5,'Rogue Points event');

    v_rp_summary:=public.bf_roguelite_battle_rp_summary(v_user,v_match);
    if (v_rp_summary->>'cards_played')::integer<>3
      or (v_rp_summary->>'lanes_won')::integer<>2
      or (v_rp_summary->>'turn_rp')::integer<>6
      or (v_rp_summary->>'turn_bonus_rp')::integer<>1
      or (v_rp_summary->>'margin_rp')::integer<>2
      or (v_rp_summary->>'relic_rp')::integer<>5
      or (v_rp_summary->>'event_rp')::integer<>5
      or (v_rp_summary->>'total_rp')::integer<>18
      or jsonb_array_length(v_rp_summary->'turns')<>1
      or (v_rp_summary->'turns'->0->>'turn')::integer<>1 then
      raise exception 'Roguelite battle RP summary did not itemize the recorded rewards: %',v_rp_summary;
    end if;

    v_retry:=public.bf_roguelite_prepare_battle(gen_random_uuid());
    v_second_match:=(v_retry->'battle'->>'match_id')::uuid;
    v_second_battle:=(v_retry->'battle'->>'id')::uuid;
    if v_second_match is null or v_second_battle is null then
      raise exception 'A second Roguelite battle was not prepared for the victory-card settlement test.';
    end if;
    update public.bf_complex_roguelite_runs
      set relics=jsonb_build_array(jsonb_build_object('id','victory_dividend'))
      where id=v_run;
    insert into public.bf_complex_roguelite_turn_rewards(match_id,run_id,turn,cards_played,lanes_won)
      values(v_second_match,v_run,1,3,2);
    insert into public.bf_complex_roguelite_rp_events(run_id,event_key,amount,reason)
      values(v_run,'turn:'||v_second_match::text||':1',6,'turn rewards'),
        (v_run,'event:'||v_second_battle::text,5,'post-battle event');
    update public.bf_complex_roguelite_battles
      set event_rolled_at=clock_timestamp(),event_payload='{"id":"fixture_event"}'::jsonb
      where id=v_second_battle;
    update public.bf_complex_matches
    set status='complete',winner_user_id=v_user,
      state=jsonb_build_object(
        'winnerUserId',v_user::text,
        'result',jsonb_build_object('laneTotals',jsonb_build_object('left',
          jsonb_build_object(v_user::text,20,'00000000-0000-4000-8000-000000000001',10)))
      )
    where id=v_second_match;
    v_settlement:=public.bf_roguelite_settle_match(v_second_match);
    select win_card_roll,win_card_reward into v_card_roll,v_card_reward
    from public.bf_complex_roguelite_battles where id=v_second_battle;
    if v_card_roll is null or v_card_roll<0 or v_card_roll>99 then
      raise exception 'A settled victory must store its 0–99 random card-reward roll.';
    end if;
    if (v_card_roll<10) is distinct from (v_card_reward is not null) then
      raise exception 'Winning card reward roll % did not match its persisted reward: %',v_card_roll,v_card_reward;
    end if;
    v_rp_summary:=public.bf_roguelite_battle_rp_summary(v_user,v_second_match);
    select (last_result->>'points_earned')::integer into v_points_earned
      from public.bf_complex_roguelite_runs where id=v_run;
    v_summary_total:=(v_rp_summary->>'total_rp')::integer;
    if v_points_earned is distinct from 18 or v_summary_total is distinct from 18 then
      raise exception 'Settlement and battle summary should both include 6 turn, 2 margin, 5 relic, and 5 event RP; saved %, summary %.',
        v_points_earned,v_summary_total;
    end if;
    if v_card_reward is not null then
      select obtained_card_ids into v_run_card_ids from public.bf_complex_roguelite_runs where id=v_run;
      if not (v_card_reward->>'id')::uuid=any(v_run_card_ids) then
        raise exception 'The victory card reward was not added to the active run roster.';
      end if;
      if not exists(select 1 from public.cards where id=(v_card_reward->>'id')::uuid and owner_id=v_user) then
        raise exception 'The victory card reward was not added to the player collection.';
      end if;
      if v_rp_summary->'card_reward'<>v_card_reward then
        raise exception 'The battle reward summary did not return the awarded card.';
      end if;
    end if;
    select cardinality(obtained_card_ids) into v_run_cards_after
    from public.bf_complex_roguelite_runs where id=v_run;
    v_settlement:=public.bf_roguelite_settle_match(v_second_match);
    if (select win_card_reward from public.bf_complex_roguelite_battles where id=v_second_battle)
      is distinct from v_card_reward then
      raise exception 'Retrying settlement changed the saved victory-card reward.';
    end if;
    if (select cardinality(obtained_card_ids) from public.bf_complex_roguelite_runs where id=v_run)
      is distinct from v_run_cards_after then
      raise exception 'Retrying settlement must not grant the victory card a second time.';
    end if;
  end if;
end
$test$;
rollback;
