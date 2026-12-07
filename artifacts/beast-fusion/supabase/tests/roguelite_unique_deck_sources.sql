\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_start jsonb;
  v_response jsonb;
  v_run uuid;
  v_deck uuid[];
  v_duplicate_deck uuid[];
  v_duplicate_copies uuid[];
  v_duplicate_source uuid;
  v_fixture_catalog uuid;
  v_fixture_ability text;
  v_target_rarity text;
  v_target_slots integer[];
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable test DB required';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'roguelite-unique-sources-'||v_user||'@test.invalid','{"username":"RogueUniqueSourcesQA"}');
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
  if cardinality(v_deck)<>16 then raise exception 'Starting Rogue Run deck must contain sixteen cards.'; end if;
  perform public.bf_roguelite_validate_copy_deck(v_run,v_deck);

  v_response:=public.bf_roguelite_action(gen_random_uuid(),'edit_deck',
    jsonb_build_object('deck_id','deck-1','copy_ids',to_jsonb(v_deck)));

  select lower(c.rarity) into v_target_rarity
  from unnest(v_deck) with ordinality selected(copy_id,ordinality)
  join public.bf_complex_roguelite_card_copies copy
    on copy.run_id=v_run and copy.copy_id=selected.copy_id
  join public.cards c on c.id=copy.source_card_id
  group by lower(c.rarity)
  having count(*)>=2
  order by lower(c.rarity)
  limit 1;
  if v_target_rarity is null then raise exception 'The draft must include two cards of one rarity for the duplicate-source test.'; end if;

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
  perform public.bf_roguelite_run_json(v_run);
  select array_agg(copy_id order by copy_number) into v_duplicate_copies
    from public.bf_complex_roguelite_card_copies
    where run_id=v_run and source_card_id=v_duplicate_source;
  if cardinality(v_duplicate_copies)<>2 then
    raise exception 'Both extra run copies and their data must remain stored.';
  end if;

  v_duplicate_deck:=v_deck;
  select array_agg(ordinality order by ordinality) into v_target_slots
  from (
    select selected.ordinality
    from unnest(v_deck) with ordinality selected(copy_id,ordinality)
    join public.bf_complex_roguelite_card_copies copy
      on copy.run_id=v_run and copy.copy_id=selected.copy_id
    join public.cards c on c.id=copy.source_card_id
    where lower(c.rarity)=v_target_rarity
    order by selected.ordinality
    limit 2
  ) slots;
  v_duplicate_deck[v_target_slots[1]]:=v_duplicate_copies[1];
  v_duplicate_deck[v_target_slots[2]]:=v_duplicate_copies[2];

  begin
    perform public.bf_roguelite_action(gen_random_uuid(),'edit_deck',
      jsonb_build_object('deck_id','deck-1','copy_ids',to_jsonb(v_duplicate_deck)));
    raise exception 'Expected a duplicate source card to be rejected.';
  exception when others then
    if position('each card only once' in lower(sqlerrm))=0 then raise; end if;
  end;

  if (select saved_decks->0->'copy_ids' from public.bf_complex_roguelite_runs where id=v_run)<>to_jsonb(v_deck) then
    raise exception 'Rejected duplicate copies must not change the saved deck.';
  end if;
  if (select count(*) from public.bf_complex_roguelite_card_copies
      where run_id=v_run and source_card_id=v_duplicate_source)<>2 then
    raise exception 'Rejecting a deck must not delete or merge collected copies.';
  end if;
end
$test$;

rollback;
