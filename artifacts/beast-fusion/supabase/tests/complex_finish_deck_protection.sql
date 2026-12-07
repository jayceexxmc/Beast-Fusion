begin;
do $test$
declare
  test_user uuid := gen_random_uuid();
  card_ids uuid[] := '{}'::uuid[];
  inserted_card_id uuid;
  second_golden_id uuid;
  second_monochrome_id uuid;
  saved_deck jsonb;
  loaded_cards jsonb;
  bot_cards jsonb;
  legacy_deck_id uuid;
  rarity_value text;
  denied boolean;
  i integer;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(test_user,'complex-finishes-'||test_user||'@test.invalid','{"username":"ComplexFinishQA"}');
  perform set_config('request.jwt.claim.sub',test_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();

  for i in 1..16 loop
    rarity_value := case
      when i <= 3 then 'common'
      when i <= 6 then 'uncommon'
      when i <= 9 then 'rare'
      when i <= 12 then 'epic'
      when i <= 14 then 'legendary'
      else 'mythical'
    end;
    insert into public.cards(
      owner_id,name,element,power,category,rarity,copies,complex_ability_id,
      discovery_identity,image_path,is_golden,is_monochrome
    )
    values(
      test_user,'Finish deck fixture '||i,'Water',4,'Animal',rarity_value,1,'herd',
      'complex-finish:'||gen_random_uuid()::text,'fixture.png',i=1,i=2
    )
    returning id into inserted_card_id;
    card_ids := array_append(card_ids,inserted_card_id);
  end loop;

  saved_deck := public.bf_complex_deck_save(null,'Finish protection deck',card_ids);
  loaded_cards := public.bf_complex_match_deck_cards(test_user,(saved_deck->>'id')::uuid);
  assert jsonb_array_length(loaded_cards)=16,'A legal deck with one of each finish should load.';
  assert (select count(*)=1 from jsonb_array_elements(loaded_cards) card where (card->>'isGolden')::boolean),
    'Match data must include exactly one Golden card.';
  assert (select count(*)=1 from jsonb_array_elements(loaded_cards) card where (card->>'isMonochrome')::boolean),
    'Match data must include exactly one Monochrome card.';

  update public.bf_catalog_presentation set art_only=false where singleton;
  bot_cards := public.bf_complex_match_bot_cards(test_user,gen_random_uuid());
  assert jsonb_array_length(bot_cards)=16,'The bot deck should still contain 16 cards.';
  assert (select count(*)=1 from jsonb_array_elements(bot_cards) card where (card->>'isGolden')::boolean),
    'Bot deck data must preserve its one Golden card.';
  assert (select count(*)=1 from jsonb_array_elements(bot_cards) card where (card->>'isMonochrome')::boolean),
    'Bot deck data must preserve its one Monochrome card.';

  insert into public.cards(
    owner_id,name,element,power,category,rarity,copies,complex_ability_id,
    discovery_identity,image_path,is_golden
  )
  values(test_user,'Second Golden fixture','Water',4,'Animal','common',1,'herd',
    'complex-finish:'||gen_random_uuid()::text,'fixture.png',true)
  returning id into second_golden_id;
  insert into public.cards(
    owner_id,name,element,power,category,rarity,copies,complex_ability_id,
    discovery_identity,image_path,is_monochrome
  )
  values(test_user,'Second Monochrome fixture','Water',4,'Animal','common',1,'herd',
    'complex-finish:'||gen_random_uuid()::text,'fixture.png',true)
  returning id into second_monochrome_id;

  denied := false;
  begin
    card_ids[3] := second_golden_id;
    perform public.bf_complex_deck_save(null,'Duplicate Golden deck',card_ids);
    raise exception 'A deck with two Golden cards was saved';
  exception when raise_exception then
    if sqlerrm like '%at most one Golden card%' then denied := true; else raise; end if;
  end;
  assert denied,'Saving must reject a second Golden card.';

  denied := false;
  begin
    card_ids[3] := second_monochrome_id;
    perform public.bf_complex_deck_save(null,'Duplicate Monochrome deck',card_ids);
    raise exception 'A deck with two Monochrome cards was saved';
  exception when raise_exception then
    if sqlerrm like '%at most one Monochrome card%' then denied := true; else raise; end if;
  end;
  assert denied,'Saving must reject a second Monochrome card.';

  insert into public.bf_complex_decks(owner_id,name,card_ids)
  values(test_user,'Legacy duplicate finish deck',array[card_ids[1],card_ids[2],second_golden_id]||card_ids[4:16])
  returning id into legacy_deck_id;
  denied := false;
  begin
    perform public.bf_complex_match_deck_cards(test_user,legacy_deck_id);
    raise exception 'A legacy deck with duplicate finishes loaded into a match';
  exception when raise_exception then
    if sqlerrm like '%more than one Golden card%' then denied := true; else raise; end if;
  end;
  assert denied,'Match loading must reject legacy decks with duplicate finishes.';

end
$test$;
rollback;
