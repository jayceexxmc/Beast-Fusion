\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_second_user uuid:=gen_random_uuid();
  v_start jsonb;
  v_response jsonb;
  v_run uuid;
  v_second_run uuid;
  v_deck uuid[];
  v_reversed uuid[];
  v_duplicate_deck uuid[];
  v_duplicate_copies uuid[];
  v_duplicate_source uuid;
  v_fixture_catalog uuid;
  v_fixture_ability text;
  v_target_rarity text;
  v_target_slots integer[];
  v_modifier jsonb;
  v_preview jsonb;
  v_preview_again jsonb;
  v_prepare_definition text;
  v_optional_preview jsonb;
  v_optional_response jsonb;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable test DB required';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'roguelite-decks-'||v_user||'@test.invalid','{"username":"RogueDecksQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,10000)
    on conflict(user_id) do update set balance=10000;

  v_start:=public.bf_roguelite_start(gen_random_uuid());
  v_run:=(v_start->'run'->>'id')::uuid;
  select array_agg((draft.card->>'id')::uuid order by draft.ordinal)
    into v_deck
    from jsonb_array_elements(v_start->'draft_pack') with ordinality draft(card,ordinal);
  if cardinality(v_deck)<>16 then raise exception 'Starting Roguelite deck must contain sixteen cards.'; end if;

  v_response:=public.bf_roguelite_action(gen_random_uuid(),'edit_deck',
    jsonb_build_object('deck_id','deck-1','card_ids',to_jsonb(v_deck)));
  if v_response->'run'->>'main_deck_id'<>'deck-1'
    or jsonb_array_length(v_response->'run'->'saved_decks')<>1
    or v_response->'run'->'saved_decks'->0->>'name'<>'Main Deck'
    or jsonb_array_length(v_response->'run'->'saved_decks'->0->'copy_ids')<>16 then
    raise exception 'The first saved run deck must become the main deck.';
  end if;

  v_response:=public.bf_roguelite_action(gen_random_uuid(),'create_deck',
    jsonb_build_object('name','Boss counter'));
  if jsonb_array_length(v_response->'run'->'saved_decks')<>2 then
    raise exception 'A run must retain more than one saved deck.';
  end if;
  if v_response->'run'->'saved_decks'->1->>'id'<>'deck-2'
    or v_response->'run'->'saved_decks'->1->>'name'<>'Boss counter'
    or v_response->'run'->'saved_decks'->1->'card_ids'<>to_jsonb(v_deck)
    or v_response->'run'->'saved_decks'->1->'copy_ids'<>v_response->'run'->'saved_decks'->0->'copy_ids' then
    raise exception 'A new deck must start as a copy of the main deck.';
  end if;

  v_response:=public.bf_roguelite_action(gen_random_uuid(),'rename_deck',
    jsonb_build_object('deck_id','deck-2','name','Stormbreakers'));
  if v_response->'run'->'saved_decks'->1->>'name'<>'Stormbreakers' then
    raise exception 'Renaming a saved run deck must persist the supplied name.';
  end if;

  select array_agg(value::uuid order by position desc) into v_reversed
    from jsonb_array_elements_text(v_response->'run'->'saved_decks'->1->'copy_ids')
      with ordinality cards(value,position);
  v_response:=public.bf_roguelite_action(gen_random_uuid(),'edit_deck',
    jsonb_build_object('deck_id','deck-2','copy_ids',to_jsonb(v_reversed)));
  if v_response->'run'->>'main_deck_id'<>'deck-1'
    or v_response->'run'->'deck'->0->>'id'<>v_response->'run'->'saved_decks'->0->'copy_ids'->>0 then
    raise exception 'Editing a non-main deck must not change the main battle deck.';
  end if;

  v_response:=public.bf_roguelite_action(gen_random_uuid(),'set_main_deck',
    jsonb_build_object('deck_id','deck-2'));
  if v_response->'run'->>'main_deck_id'<>'deck-2'
    or v_response->'run'->'deck'->0->>'id'<>v_reversed[1]::text then
    raise exception 'Selecting a saved deck as main must update the active battle deck.';
  end if;

  select lower(c.rarity) into v_target_rarity
  from unnest(v_reversed) with ordinality selected(copy_id,ordinality)
  join public.bf_complex_roguelite_card_copies copy
    on copy.run_id=v_run and copy.copy_id=selected.copy_id
  join public.cards c on c.id=copy.source_card_id
  group by lower(c.rarity)
  having count(*)>=2
  order by lower(c.rarity)
  limit 1;
  if v_target_rarity is null then raise exception 'The draft must include two cards of one rarity for the duplicate-copy test.'; end if;
  select id into v_fixture_ability from public.bf_complex_ability_catalog
    where not fakimal_only and deck_limit is null order by id limit 1;
  select catalog.id into v_fixture_catalog
  from public.bf_animal_catalog catalog
  join public.bf_shared_defaults defaults on defaults.identity='animal:'||catalog.id::text
    and defaults.retired=false and defaults.exclusive=false
  where lower(catalog.rarity)=v_target_rarity and catalog.complex_ability_id=v_fixture_ability
    and public.bf_roguelite_card_has_art(catalog.id)
    and not exists (
      select 1
      from unnest((select obtained_card_ids from public.bf_complex_roguelite_runs where id=v_run)) owned(card_id)
      join public.cards existing_card on existing_card.id=owned.card_id
      where existing_card.source_catalog_id=catalog.id
    )
  order by catalog.id limit 1;
  if v_fixture_catalog is null then raise exception 'A matching unlimited-ability test card is required for a duplicate.'; end if;
  v_duplicate_source:=public.bf_roguelite_grant_card(v_user,v_fixture_catalog);
  perform public.bf_roguelite_grant_card(v_user,v_fixture_catalog);
  update public.bf_complex_roguelite_runs
  set obtained_card_ids=obtained_card_ids||array[v_duplicate_source,v_duplicate_source]
  where id=v_run;
  v_response:=public.bf_roguelite_run_json(v_run);
  select array_agg(copy_id order by copy_number) into v_duplicate_copies
  from public.bf_complex_roguelite_card_copies
  where run_id=v_run and source_card_id=v_duplicate_source;
  if cardinality(v_duplicate_copies)<>2 or v_duplicate_copies[1]=v_duplicate_copies[2]
    or (select count(*) from jsonb_array_elements(v_response->'obtained_cards') card
      where card->>'source_card_id'=v_duplicate_source::text and card->>'copy_count'='2')<>2 then
    raise exception 'Each collected copy must have its own run identity and copy count.';
  end if;
  v_duplicate_deck:=v_reversed;
  select array_agg(ordinality order by ordinality) into v_target_slots
  from (
    select selected.ordinality
    from unnest(v_reversed) with ordinality selected(copy_id,ordinality)
    join public.bf_complex_roguelite_card_copies copy
      on copy.run_id=v_run and copy.copy_id=selected.copy_id
    join public.cards c on c.id=copy.source_card_id
    where lower(c.rarity)=v_target_rarity
    order by selected.ordinality
    limit 2
  ) slots;
  v_duplicate_deck[v_target_slots[1]]:=v_duplicate_copies[1];
  v_duplicate_deck[v_target_slots[2]]:=v_duplicate_copies[2];
  v_response:=public.bf_roguelite_action(gen_random_uuid(),'edit_deck',
    jsonb_build_object('deck_id','deck-2','copy_ids',to_jsonb(v_duplicate_deck)));
  if v_response->'run'->'saved_decks'->1->'copy_ids'<>to_jsonb(v_duplicate_deck)
    or (v_response->'run'->'saved_decks'->1->'card_ids')->>(v_target_slots[1]-1)<>v_duplicate_source::text
    or (v_response->'run'->'saved_decks'->1->'card_ids')->>(v_target_slots[2]-1)<>v_duplicate_source::text then
    raise exception 'A valid deck may contain two independently identified copies of one card.';
  end if;
  update public.bf_complex_roguelite_runs set rogue_points=100 where id=v_run;
  v_response:=public.bf_roguelite_action(gen_random_uuid(),'upgrade_card',
    jsonb_build_object('copy_id',v_duplicate_copies[1],'upgrade','power'));
  v_modifier:=v_response->'run'->'card_modifiers';
  if (v_modifier->(v_duplicate_copies[1]::text))->>'power'<>'1'
    or v_modifier ? v_duplicate_copies[2]::text then
    raise exception 'Upgrading one copy must not upgrade another copy of the same card.';
  end if;

  update public.bf_complex_roguelite_runs set level=10,event=null
    where id=v_run;
  v_preview:=public.bf_roguelite_boss_preview(v_run,10,false);
  v_preview_again:=public.bf_roguelite_boss_preview(v_run,10,false);
  if v_preview->>'name' is null or v_preview->>'avatar_path' is null
    or jsonb_array_length(v_preview->'cursed_relics')<>1
    or v_preview->'cursed_relics'<>v_preview_again->'cursed_relics'
    or v_preview->>'boss_number'<>v_preview_again->>'boss_number' then
    raise exception 'A mandatory Boss preview must be complete and stable across reloads.';
  end if;
  v_prepare_definition:=lower(pg_get_functiondef('public.bf_roguelite_prepare_battle(uuid)'::regprocedure));
  if position('boss_preview:=public.bf_roguelite_boss_preview(r.id,r.level,false)' in v_prepare_definition)=0
    or position('cursed_relics:=coalesce(boss_preview->''cursed_relics'',''[]''::jsonb)' in v_prepare_definition)=0 then
    raise exception 'Mandatory Boss battles are not wired to the stable relic preview.';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
    values(v_second_user,'roguelite-boss-preview-'||v_second_user||'@test.invalid','{"username":"RogueBossPreviewQA"}');
  perform set_config('request.jwt.claim.sub',v_second_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_second_user,10000)
    on conflict(user_id) do update set balance=10000;
  v_start:=public.bf_roguelite_start(gen_random_uuid());
  v_second_run:=(v_start->'run'->>'id')::uuid;
  select array_agg((draft.card->>'id')::uuid order by draft.ordinal)
    into v_deck
    from jsonb_array_elements(v_start->'draft_pack') with ordinality draft(card,ordinal);
  perform public.bf_roguelite_action(gen_random_uuid(),'edit_deck',
    jsonb_build_object('deck_id','deck-1','card_ids',to_jsonb(v_deck)));
  update public.bf_complex_roguelite_runs
    set event=jsonb_build_object('id','optional_boss','choices',jsonb_build_array('fight_boss','skip_boss_event'))
    where id=v_second_run;
  v_optional_preview:=public.bf_roguelite_boss_preview(v_second_run,1,true);
  v_optional_response:=public.bf_roguelite_action(gen_random_uuid(),'choose_event',
    jsonb_build_object('choice','fight_boss'));
  if v_optional_response->'run'->'pending_battle'->>'opponent_name'<>v_optional_preview->>'name'
    or v_optional_response->'run'->'pending_battle'->'cursed_relics'<>v_optional_preview->'cursed_relics' then
    raise exception 'The optional Boss encounter must use the exact relics shown in its preview.';
  end if;
end
$test$;

rollback;
