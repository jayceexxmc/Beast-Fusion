\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user uuid:='70500000-0000-0000-0000-000000000001';
  v_other uuid:='70500000-0000-0000-0000-000000000002';
  v_run uuid; v_state jsonb; v_same jsonb; v_choice jsonb; v_response jsonb;
  v_request uuid:=gen_random_uuid(); v_battle uuid; v_match uuid; v_setup jsonb;
  v_before integer; v_after integer; v_reward jsonb; v_result jsonb; v_error boolean;
  v_deck jsonb; v_fusion uuid; v_identity text:='fusion:encounter-fixture';
  v_keep_mythic uuid; v_available_mythics integer;
begin
  if current_database()<>'beast_fusion_test' then raise exception 'Disposable database only.'; end if;
  insert into auth.users(id,email,raw_user_meta_data) values
    (v_user,'encounters@game.test','{"username":"Encounter Test"}'),
    (v_other,'encounters-other@game.test','{"username":"Other Encounter Test"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,100000)
    on conflict(user_id) do update set balance=100000;
  v_result:=public.bf_roguelite_start(gen_random_uuid());
  v_run:=(v_result#>>'{run,id}')::uuid;
  if v_run is null then raise exception 'Run did not start.'; end if;
  v_state:=public.bf_roguelite_encounters();
  v_same:=public.bf_roguelite_encounters();
  if v_state<>v_same or jsonb_array_length(v_state->'choices')<>3 then
    raise exception 'Choices must persist unchanged across refreshes.'; end if;
  if exists(
    select 1 from jsonb_array_elements((select choices from public.bf_roguelite_encounter_sets
      where run_id=v_run and level=1)) choice
    where not (choice->>'boss')::boolean and (choice->>'mythic_count')::integer not between 0 and 1
  ) then raise exception 'Floors 1–10 must retain the existing bot Mythical range.'; end if;
  if exists(select 1 from jsonb_array_elements(v_state->'choices') c
    where c ? 'opponent_deck' or coalesce((c->>'rp_boost')::integer,0) not in (0,5,10,15,20,25)
      or nullif(c->>'avatar_path','') is null or nullif(c->>'archetype','') is null
      or (c->'pack_reward'='null'::jsonb and c->'event'='null'::jsonb)
      or (not(c->>'boss')::boolean and c#>>'{pack_reward,id}' in ('mythic_pack','fusion_pack'))) then
    raise exception 'Invalid public opponent metadata, reward, or leaked deck.'; end if;
  if has_table_privilege('authenticated','public.bf_roguelite_encounter_sets','select')
    or has_function_privilege('authenticated','public.bf_roguelite_encounter_pack(uuid,jsonb)','execute')
    or has_function_privilege('anon','public.bf_roguelite_encounters()','execute') then
    raise exception 'Private encounter data or internal grants are exposed.'; end if;

  -- A controlled guaranteed pack exercises actual prepare and settlement.
  v_choice:=v_state#>'{choices,0}';
  update public.bf_roguelite_encounter_sets set choices=jsonb_set(jsonb_set(choices,'{0,pack_reward}',
    '{"id":"wild_pack","name":"Wild Pack","kind":"pack","visual_id":"wild_pack"}'),'{0,event}','null'::jsonb)
    where run_id=v_run and level=1;
  v_response:=public.bf_roguelite_choose_encounter(v_request,(v_choice->>'id')::uuid);
  v_battle:=(v_response#>>'{battle,id}')::uuid;
  v_match:=(v_response#>>'{battle,match_id}')::uuid;
  if v_match is null or v_response<>public.bf_roguelite_choose_encounter(v_request,(v_choice->>'id')::uuid) then
    raise exception 'Prepare retry did not preserve the same battle.'; end if;
  if (select count(*) from public.bf_complex_roguelite_battles where run_id=v_run)<>1 then
    raise exception 'Choosing twice duplicated the battle.'; end if;
  v_error:=false;
  begin perform public.bf_roguelite_choose_encounter(gen_random_uuid(),(v_state#>>'{choices,1,id}')::uuid);
  exception when others then v_error:=true; end;
  if not v_error then raise exception 'The opponent changed after committing a choice.'; end if;
  v_setup:=public.bf_roguelite_battle_setup(v_user,v_match);
  if v_setup->>'opponent_avatar_path'<>v_choice->>'avatar_path'
    or v_setup->>'opponent_name'<>v_choice->>'name'
    or v_setup->>'boss_archetype'<>v_choice->>'archetype'
    or v_setup->'bot_relics'<>v_choice->'relics'
    or jsonb_array_length(v_setup->'opponent_deck')<>16 then
    raise exception 'Actual opponent does not match its preview.'; end if;
  perform set_config('request.jwt.claim.sub',v_other::text,true);
  v_error:=false;
  begin perform public.bf_roguelite_choose_encounter(gen_random_uuid(),(v_choice->>'id')::uuid);
  exception when others then v_error:=true; end;
  if not v_error then raise exception 'Another account selected this encounter.'; end if;
  perform set_config('request.jwt.claim.sub',v_user::text,true);

  select cardinality(obtained_card_ids) into v_before from public.bf_complex_roguelite_runs where id=v_run;
  update public.bf_complex_matches set status='complete',
    state=jsonb_build_object('winnerUserId',v_user,'players','[]'::jsonb,'turn',6,
      'result',jsonb_build_object('laneTotals','{}'::jsonb)) where id=v_match;
  v_result:=public.bf_roguelite_settle_match(v_match);
  v_reward:=v_result#>'{last_result,pack_reward}';
  if jsonb_array_length(v_reward->'cards')<>3 or v_reward->>'name'<>'Wild Pack'
    or (v_result#>>'{last_result,encounter_rp}')::integer<>(v_choice->>'rp_boost')::integer then
    raise exception 'Guaranteed pack or RP boost was not delivered: %',v_result->'last_result'; end if;
  if (v_result->>'level')::integer<>2 then raise exception 'A selected encounter must advance exactly one floor.'; end if;
  if (select count(*) from public.bf_complex_roguelite_rp_events
      where run_id=v_run and event_key='encounter:'||v_match::text)<>1 then
    raise exception 'The boost was not recorded exactly once.'; end if;
  select cardinality(obtained_card_ids) into v_after from public.bf_complex_roguelite_runs where id=v_run;
  v_same:=public.bf_roguelite_settle_match(v_match);
  if v_same<>v_result or (select cardinality(obtained_card_ids) from public.bf_complex_roguelite_runs where id=v_run)<>v_after
    or v_after<v_before+3 then raise exception 'Settlement duplicated or lost pack cards.'; end if;
  v_setup:=public.bf_roguelite_battle_rp_summary(v_user,v_match);
  if (v_setup->>'total_rp')::integer<>(v_result#>>'{last_result,points_earned}')::integer
    or v_setup->'pack_reward'<>v_reward then raise exception 'The summary omitted the selected reward.'; end if;

  -- A named event occurs after a win even without the ordinary event roll.
  v_state:=public.bf_roguelite_encounters();
  v_choice:=v_state#>'{choices,0}';
  update public.bf_roguelite_encounter_sets set choices=jsonb_set(jsonb_set(choices,'{0,pack_reward}','null'),
    '{0,event}','{"id":"rogue_points","title":"RP Cache","description":"Find RP."}') where run_id=v_run and level=2;
  v_response:=public.bf_roguelite_choose_encounter(gen_random_uuid(),(v_choice->>'id')::uuid);
  v_match:=(v_response#>>'{battle,match_id}')::uuid;
  update public.bf_complex_matches set status='complete',
    state=jsonb_build_object('winnerUserId',v_user,'players','[]'::jsonb,'turn',6) where id=v_match;
  v_result:=public.bf_roguelite_settle_match(v_match);
  if v_result#>>'{event,id}'<>'rogue_points' then raise exception 'The advertised event did not occur.'; end if;

  -- Floor 11 introduces two to four Mythicals for regular bots, and Bosses use
  -- four when the eligible catalog is large enough.
  select count(*) into v_available_mythics
  from public.bf_active_animal_catalog a
  join public.bf_animal_catalog catalog on catalog.id=a.id
  join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
  where a.rarity='mythical' and catalog.complex_ability_id is not null
    and not coalesce(sd.exclusive,false) and public.bf_roguelite_card_has_art(a.id);
  if v_available_mythics<4 then raise exception 'Test fixture needs four eligible Mythicals.'; end if;
  create temporary table rogue_test_eligible_mythics on commit drop as
    select a.id
    from public.bf_active_animal_catalog a
    join public.bf_animal_catalog catalog on catalog.id=a.id
    join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
    where a.rarity='mythical' and catalog.complex_ability_id is not null
      and not coalesce(sd.exclusive,false) and public.bf_roguelite_card_has_art(a.id);
  update public.bf_complex_roguelite_runs set level=11,status='active',event=null where id=v_run;
  v_state:=public.bf_roguelite_encounters();
  if jsonb_array_length(v_state->'choices')<>3 or exists(
    select 1 from jsonb_array_elements((select choices from public.bf_roguelite_encounter_sets
      where run_id=v_run and level=11)) choice
    where jsonb_array_length(choice->'opponent_deck')<>16
      or (case when (choice->>'boss')::boolean then (choice->>'mythic_count')::integer<>4
        else (choice->>'mythic_count')::integer not between 2 and 4 end)
  ) then raise exception 'Floor 11 bot/Boss decks need 2–4/4 Mythicals and all 16 cards.'; end if;

  -- Retire every eligible Mythical except one to exercise a genuinely short
  -- source pool. Bot and Boss decks must fill their remaining slots normally.
  select id into v_keep_mythic from rogue_test_eligible_mythics order by id limit 1;
  if v_keep_mythic is null then raise exception 'Test fixture is missing an eligible Mythical.'; end if;
  update public.bf_shared_defaults sd set retired=true
  where sd.identity in (select 'animal:'||id::text from rogue_test_eligible_mythics)
    and sd.identity<>'animal:'||v_keep_mythic::text;
  update public.bf_complex_roguelite_runs set level=12,event=null where id=v_run;
  v_state:=public.bf_roguelite_encounters();
  if exists(
    select 1 from jsonb_array_elements((select choices from public.bf_roguelite_encounter_sets
      where run_id=v_run and level=12)) choice
    where jsonb_array_length(choice->'opponent_deck')<>16 or (choice->>'mythic_count')::integer<>1
  ) then raise exception 'Bot decks must safely fill to 16 cards when only one eligible Mythical remains.'; end if;
  update public.bf_shared_defaults sd set retired=false
  where sd.identity in (select 'animal:'||id::text from rogue_test_eligible_mythics);

  if public.bf_roguelite_high_floor_tier(0.149999)<>1
    or public.bf_roguelite_high_floor_tier(0.15)<>2
    or public.bf_roguelite_high_floor_tier(0.299999)<>2
    or public.bf_roguelite_high_floor_tier(0.30)<>3
    or public.bf_roguelite_high_floor_tier(0.30+(0.70/3.0))<>4
    or public.bf_roguelite_high_floor_tier(0.30+(2.0*0.70/3.0))<>5 then
    raise exception 'High-floor tiers must use 15% Gentle, 15% Standard, and split the remaining 70% evenly.';
  end if;

  -- After Floor 40, lower tiers remain possible at reduced rates. Challenging+
  -- regular encounters reserve the maximum high-rarity counts.
  update public.bf_complex_roguelite_runs set level=41,event=null where id=v_run;
  v_state:=public.bf_roguelite_encounters();
  if exists(
    select 1
    from jsonb_array_elements((select choices from public.bf_roguelite_encounter_sets
      where run_id=v_run and level=41)) choice
    where not (choice->>'boss')::boolean and (
      choice->>'difficulty' not in ('Gentle','Standard','Challenging','Hard','Elite')
      or (choice->>'difficulty' in ('Challenging','Hard','Elite') and (
        (select count(*) from jsonb_array_elements(choice->'opponent_deck') card
          where card->>'rarity'='mythical')<4
        or (select count(*) from jsonb_array_elements(choice->'opponent_deck') card
          where card->>'rarity'='epic')<5
        or (select count(*) from jsonb_array_elements(choice->'opponent_deck') card
          where card->>'rarity'='legendary')<5))
    )
  ) then raise exception 'Floor 41+ non-Boss decks must use Challenging+ difficulty and maximize high rarities.'; end if;
  if not exists(
    select 1 from jsonb_array_elements((select choices from public.bf_roguelite_encounter_sets
      where run_id=v_run and level=41)) choice where not (choice->>'boss')::boolean
  ) then raise exception 'Floor 41+ must still offer regular bot encounters.'; end if;

  -- Scheduled Boss floors remain mandatory. Previewed curses are used verbatim.
  update public.bf_complex_roguelite_runs set level=10 where id=v_run;
  v_state:=public.bf_roguelite_encounters();
  if jsonb_array_length(v_state->'choices')<>1 or v_state#>>'{choices,0,boss}'<>'true'
    or v_state#>>'{choices,0,pack_reward,id}' not in ('mythic_pack','fusion_pack')
    or (v_state#>>'{choices,0,fusion_count}')::integer>2
    or (v_state#>>'{choices,0,mythic_count}')::integer<>4 then
    raise exception 'Mandatory Boss floor, four available Mythicals, or first-40 Fusion cap was not preserved.'; end if;
  v_choice:=v_state#>'{choices,0}';
  v_response:=public.bf_roguelite_choose_encounter(gen_random_uuid(),(v_choice->>'id')::uuid);
  v_match:=(v_response#>>'{battle,match_id}')::uuid;
  v_setup:=public.bf_roguelite_battle_setup(v_user,v_match);
  if v_setup->'cursed_relics'<>v_choice->'cursed_relics' then raise exception 'Boss curses changed after selection.'; end if;
  update public.bf_complex_matches set status='complete',
    state=jsonb_build_object('winnerUserId','00000000-0000-4000-8000-000000000001','players','[]'::jsonb,'turn',6) where id=v_match;
  v_result:=public.bf_roguelite_settle_match(v_match);
  if v_result->>'status'<>'awaiting_life' or v_result#>'{last_result,pack_reward}'<>'null'::jsonb
    or (v_result#>>'{last_result,encounter_rp}')::integer<>0 then
    raise exception 'A loss awarded a guarantee or broke the first Boss retry.'; end if;

  -- Explicit public Fusion fixture: cap both early/late Boss deck compositions.
  insert into public.bf_discoveries(kind,identity,name,element,power,rarity,species,art_seed,
    founder_id,founder_username,discovered_at)
    values('fusion',v_identity,'Encounter Fusion','Air',4,'rare','test',705,v_user,'Encounter Test',now())
    returning id into v_fusion;
  insert into public.bf_shared_defaults(identity,image_path) values(v_identity,'test/encounter-fusion.webp');
  insert into storage.objects(id,bucket_id,name,metadata) values(gen_random_uuid(),'catalog-art','test/encounter-fusion.webp','{}');
  select opponent_deck->'cards' into v_deck from public.bf_complex_roguelite_battles where id=(v_response#>>'{battle,id}')::uuid;
  v_setup:=public.bf_roguelite_encounter_fusions(v_deck,40,99);
  if jsonb_array_length(v_setup)<>16 or (select count(*) from jsonb_array_elements(v_setup)c where c->>'category'='Fusion')>2
    or not exists(select 1 from jsonb_array_elements(v_setup)c where c->>'cardId'=v_fusion::text) then
    raise exception 'Early Boss Fusion composition failed.'; end if;
  v_setup:=public.bf_roguelite_encounter_fusions(v_deck,90,99);
  if jsonb_array_length(v_setup)<>16 or (select count(*) from jsonb_array_elements(v_setup)c where c->>'category'='Fusion')>6 then
    raise exception 'Late Boss Fusion cap failed.'; end if;

  -- Workers can deliver a shared-Fusion pack without a user's JWT context.
  perform set_config('request.jwt.claim.sub','',true);
  v_reward:=public.bf_roguelite_encounter_pack(v_run,
    '{"id":"fusion_pack","name":"Fusion Pack","visual_id":"fusion_pack"}');
  if jsonb_array_length(v_reward->'cards')<>3 or exists(
    select 1 from jsonb_array_elements(v_reward->'cards') c where c->>'category'<>'Fusion'
  ) then raise exception 'Worker Fusion-pack delivery failed.'; end if;
  perform set_config('request.jwt.claim.sub',v_user::text,true);

  -- Boss selection replaces the old random Boss pack; it must not double it.
  update public.bf_complex_roguelite_runs set level=20,status='active',event=null where id=v_run;
  v_state:=public.bf_roguelite_encounters();
  v_choice:=v_state#>'{choices,0}';
  update public.bf_roguelite_encounter_sets set choices=jsonb_set(choices,'{0,pack_reward}',
    '{"id":"mythic_pack","name":"Mythic Pack","kind":"pack","visual_id":"mythic_pack"}')
    where run_id=v_run and level=20;
  v_response:=public.bf_roguelite_choose_encounter(gen_random_uuid(),(v_choice->>'id')::uuid);
  v_match:=(v_response#>>'{battle,match_id}')::uuid;
  select cardinality(obtained_card_ids) into v_before from public.bf_complex_roguelite_runs where id=v_run;
  update public.bf_complex_matches set status='complete',
    state=jsonb_build_object('winnerUserId',v_user,'players','[]'::jsonb,'turn',6) where id=v_match;
  v_result:=public.bf_roguelite_settle_match(v_match);
  select cardinality(obtained_card_ids) into v_after from public.bf_complex_roguelite_runs where id=v_run;
  if v_result#>>'{last_result,pack_reward,name}'<>'Mythic Pack'
    or v_after-v_before<>3+jsonb_array_length(v_result#>'{last_result,card_rewards}')
    or not exists(select 1 from jsonb_array_elements(v_result#>'{last_result,pack_reward,cards}') c
      where c->>'rarity'='mythical') then
    raise exception 'Boss pack was duplicated, replaced, or did not guarantee a Mythic.'; end if;
  if public.bf_roguelite_settle_match(v_match)<>v_result then raise exception 'Boss reward retry changed the receipt.'; end if;
  -- A rare Boss choice occupies a regular floor; its saved preview must remain
  -- available after reload, and victory advances only that single floor.
  select choice into v_choice from public.bf_roguelite_encounter_sets s
    cross join lateral jsonb_array_elements(s.choices) choice where s.run_id=v_run and s.level=20;
  v_choice:=v_choice||jsonb_build_object('id',gen_random_uuid(),'optional',true);
  v_state:=public.bf_roguelite_encounters();
  update public.bf_roguelite_encounter_sets set choices=jsonb_build_array(v_choice) where run_id=v_run and level=21;
  v_response:=public.bf_roguelite_choose_encounter(gen_random_uuid(),(v_choice->>'id')::uuid);
  v_match:=(v_response#>>'{battle,match_id}')::uuid;
  v_setup:=public.bf_roguelite_boss_preview(v_run,21,true);
  if v_response#>>'{run,pending_battle,optional}'<>'true'
    or v_setup->>'name'<>v_choice->>'name' or v_setup->'cursed_relics'<>v_choice->'cursed_relics'
    or v_setup->>'avatar_path'<>v_choice->>'avatar_path' then
    raise exception 'The selected optional Boss cannot resume with the same preview.'; end if;
  update public.bf_complex_matches set status='complete',
    state=jsonb_build_object('winnerUserId',v_user,'players','[]'::jsonb,'turn',6) where id=v_match;
  v_result:=public.bf_roguelite_settle_match(v_match);
  if (v_result->>'level')::integer<>22 then raise exception 'Optional Boss choices must advance one regular floor.'; end if;
end
$test$;
rollback;
