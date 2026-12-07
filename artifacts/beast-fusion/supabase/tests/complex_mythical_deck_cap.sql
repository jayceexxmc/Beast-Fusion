begin;
do $test$
declare
  test_user uuid := gen_random_uuid();
  card_ids uuid[] := '{}'::uuid[];
  over_cap_ids uuid[];
  inserted_card_id uuid;
  saved_deck jsonb;
  legacy_deck_id uuid;
  bot_cards jsonb;
  rarity_value text;
  denied boolean := false;
  i integer;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(test_user,'complex-mythic-cap-'||test_user||'@test.invalid','{"username":"ComplexMythicCapQA"}');
  perform set_config('request.jwt.claim.sub',test_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();

  for i in 1..17 loop
    rarity_value := case
      when i <= 3 then 'common'
      when i <= 6 then 'uncommon'
      when i <= 9 then 'rare'
      when i <= 12 then 'epic'
      when i <= 14 then 'legendary'
      else 'mythical'
    end;
    insert into public.cards(
      owner_id,name,element,power,category,rarity,copies,
      complex_ability_id,discovery_identity,image_path
    )
    values(
      test_user,'Mythic cap fixture '||i,'Water',4,'Animal',rarity_value,1,
      'herd','complex-mythic-cap:'||gen_random_uuid()::text,'fixture.png'
    )
    returning id into inserted_card_id;
    card_ids := array_append(card_ids,inserted_card_id);
  end loop;

  saved_deck := public.bf_complex_deck_save(null,'Two Mythic deck',card_ids[1:16]);
  assert jsonb_array_length(public.bf_complex_match_deck_cards(
    test_user,(saved_deck->>'id')::uuid
  )) = 16,'A deck with exactly two Mythical cards should save and load.';

  over_cap_ids := card_ids[1:13] || card_ids[15:17];
  denied := false;
  begin
    perform public.bf_complex_deck_save(null,'Three Mythic deck',over_cap_ids);
    raise exception 'A deck with three Mythical cards was saved';
  exception when raise_exception then
    if sqlerrm like '%at most two Mythical cards%' then denied := true; else raise; end if;
  end;
  assert denied,'Deck saving must reject a third Mythical card.';

  insert into public.bf_complex_decks(owner_id,name,card_ids)
  values(test_user,'Legacy three Mythic deck',over_cap_ids)
  returning id into legacy_deck_id;
  denied := false;
  begin
    perform public.bf_complex_match_deck_cards(test_user,legacy_deck_id);
    raise exception 'A legacy deck with three Mythical cards loaded into a match';
  exception when raise_exception then
    if sqlerrm like '%more than two Mythical cards%' then denied := true; else raise; end if;
  end;
  assert denied,'Match setup must reject legacy decks with more than two Mythical cards.';

  update public.bf_catalog_presentation set art_only=false where singleton;
  bot_cards := public.bf_complex_match_bot_cards(test_user,gen_random_uuid());
  assert jsonb_array_length(bot_cards)=16,'The bot should still build a full deck.';
  assert (
    select count(*) <= 2
    from jsonb_array_elements(bot_cards) selected(card)
    where lower(selected.card->>'rarity')='mythical'
  ),'Bot decks must obey the two-Mythical-card cap.';
end
$test$;
rollback;
